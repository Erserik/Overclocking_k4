"""Операции склада — режим C («как работает приложение»).

Правила кейса:
- подтверждение заказа — всё или ничего: резерв ставится, только если ВСЕ строки помещаются в доступный остаток;
- одинаковые SKU складываются до проверки наличия;
- каждый переход выполняется один раз: подтверждение защищено ключом запроса (`key`), выдача и отмена — ключом
  операции (`op_key`); повтор с тем же ключом возвращает прежний результат и склад не трогает, тот же ключ с
  другим составом — конфликт;
- выдача может быть частичной; запрос больше остатка по заказу хотя бы в одной строке отклоняется целиком;
- отмена освобождает только невыданное.

Целостность — одна транзакция `transaction.atomic()`; в настройках SQLite включён режим IMMEDIATE, поэтому две
транзакции не читают один и тот же остаток одновременно: вторая ждёт, пока первая запишет резерв.

`probe` (необязательный) — запись событий «прочитал / записал / зафиксировал» для «Арены» и эксперимента.
"""
import hashlib
import json
import re

from django.conf import settings
from django.core.management.color import no_style
from django.db import connection, transaction

from .models import Movement, Operation, Order, OrderLine, Product, SeedRow


# ── Ввод ─────────────────────────────────────────────────────────────────────────────────────────────────────

def _as_qty(value):
    """Количество — положительное целое. Строку «3» принимаем, «1.5», «0», «-2», «²», True — нет.
    `isdecimal()`, а не `isdigit()`: «²» для isdigit() — цифра, а int() на нём падает (было 500)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdecimal():
        n = int(value.strip())
        return n if n > 0 else None
    return None


def parse_lines(raw):
    """Строки запроса → ({sku: qty} — одинаковые SKU сложены, в порядке ввода; {поле: ошибка})."""
    errors, merged = {}, {}
    if not isinstance(raw, list) or not raw:
        return {}, {'lines': 'Добавьте хотя бы одну позицию'}
    known = set(Product.objects.values_list('sku', flat=True))
    for i, line in enumerate(raw):
        if not isinstance(line, dict):
            errors[f'lines.{i}'] = 'Строка заказа: товар и количество'
            continue
        sku = str(line.get('sku') or '').strip().upper()
        qty = _as_qty(line.get('qty'))
        if not sku:
            errors[f'lines.{i}.sku'] = 'Выберите товар'
        elif sku not in known:
            errors[f'lines.{i}.sku'] = f'Нет товара {sku}'
        if qty is None:
            errors[f'lines.{i}.qty'] = 'Целое число больше 0'
        if f'lines.{i}.sku' in errors or qty is None:
            continue
        merged[sku] = merged.get(sku, 0) + qty
    return merged, errors


def lines_hash(merged):
    return hashlib.sha256(json.dumps(sorted(merged.items())).encode()).hexdigest()


# ── Ответы ───────────────────────────────────────────────────────────────────────────────────────────────────

def product_payload(p):
    return {'sku': p.sku, 'name': p.name, 'price': p.price, 'on_hand': p.on_hand, 'reserved': p.reserved,
            'available': p.available}


def products_payload():
    return [product_payload(p) for p in Product.objects.all()]


def order_payload(order, **extra):
    order = Order.objects.prefetch_related('lines__product').get(pk=order.pk)
    lines = [{'sku': l.product_id, 'name': l.product.name, 'price': l.price, 'ordered': l.ordered,
              'issued': l.issued, 'reserved': l.reserved, 'sum': l.price * l.ordered} for l in order.lines.all()]
    return {'id': order.id, 'number': order.number, 'status': order.status,
            'status_label': order.get_status_display(), 'total': order.total, 'key': order.key or '',
            'session': order.session, 'created_at': order.created_at.isoformat(), 'lines': lines, **extra}


def _move(product, op, order=None, op_key='', session='', d_on=0, d_res=0, note=''):
    Movement.objects.create(order=order, op=op, op_key=op_key or '', session=session or '', product=product,
                            d_on_hand=d_on, d_reserved=d_res, on_hand_after=product.on_hand,
                            reserved_after=product.reserved, note=note)


# ── Блокировки ───────────────────────────────────────────────────────────────────────────────────────────────
# SQLite (по умолчанию): запись одна на всю базу (`transaction_mode=IMMEDIATE`), всё ниже там ничего не меняет.
# PostgreSQL: блокируются только строки товаров заказа, всегда в порядке SKU — заказы на разные товары идут
# параллельно, на один SKU ждут друг друга, взаимной блокировки нет. Выдача и отмена сначала блокируют свой заказ,
# потом его товары. Запросы с одним ключом повтора идут по очереди (рекомендательная блокировка на ключ), номер
# заказа — из последовательности id: два параллельных заказа не получат один номер.

def _pg():
    return connection.vendor == 'postgresql'


def _lock_key(scope, key):
    if key and _pg():
        with connection.cursor() as cur:
            cur.execute('SELECT pg_advisory_xact_lock(hashtext(%s))', [f'{scope}:{key}'])


def _locked_products(skus):
    return {p.sku: p for p in Product.objects.select_for_update().filter(sku__in=list(skus)).order_by('sku')}


def _new_order_fields():
    if _pg():
        with connection.cursor() as cur:
            cur.execute("SELECT nextval(pg_get_serial_sequence(%s, 'id'))", [Order._meta.db_table])
            nid = cur.fetchone()[0]
        return {'id': nid, 'number': f'З-{nid:04d}'}
    return {'number': next_number()}


def next_number():
    """Номер по порядку. Не от наибольшего id: SQLite не обнуляет id после «Чистого склада», и после сброса
    шло З-0001, а следом З-0006 (нашёл фронт при прогоне). Заказы по одному не удаляются — счёт сходится."""
    return f'З-{Order.objects.count() + 1:04d}'


# ── Подтверждение ────────────────────────────────────────────────────────────────────────────────────────────

def confirm(raw_lines, key=None, session='', probe=None):
    """Подтвердить заказ: (HTTP-код, ответ). 201 — заказ в резерве; 200 replayed — тот же ключ и состав уже
    подтверждены; 409 deficit / key_conflict; 400 validation."""
    merged, errors = parse_lines(raw_lines)
    if errors:
        return 400, {'error': 'validation', 'fields': errors}
    h = lines_hash(merged)
    key = (str(key).strip()[:80] if key else '') or None
    with transaction.atomic():
        if probe:
            probe.ev('lock')
        _lock_key('confirm', key)
        if key:
            existing = Order.objects.filter(key=key).first()
            if existing:
                if probe:
                    probe.ev('replay', order=existing.number)
                if existing.request_hash == h:
                    return 200, order_payload(existing, replayed=True)
                return 409, {'error': 'key_conflict', 'order_id': existing.id,
                             'message': f'Ключ уже использован заказом {existing.number} с другим составом'}
        products = _locked_products(merged)
        deficits = []
        for sku, qty in merged.items():
            p = products[sku]
            if probe:
                probe.ev('read', sku=sku, value=p.available)
            if qty > p.available:
                # «Не хватает» — недостача именно этой строки: не больше её количества (идея Алтын Таги).
                deficits.append({'sku': sku, 'name': p.name, 'requested': qty, 'available': p.available,
                                 'short': qty - max(p.available, 0)})
        if deficits:
            short = {d['sku']: d for d in deficits}
            for sku, qty in merged.items():
                d = short.get(sku)
                _move(products[sku], Movement.REJECT, op_key=key or '', session=session,
                      note=(f'нужно {qty}, доступно {d["available"]}' if d else f'нужно {qty} — хватает'))
            if probe:
                probe.ev('reject', detail=', '.join(f'{d["sku"]} не хватает {d["short"]}' for d in deficits))
            return 409, {'error': 'deficit', 'deficits': deficits}
        order = Order.objects.create(**_new_order_fields(), key=key, request_hash=h, session=session or '',
                                     total=sum(products[s].price * q for s, q in merged.items()))
        for sku, qty in merged.items():
            p = products[sku]
            OrderLine.objects.create(order=order, product=p, price=p.price, ordered=qty)
            p.reserved += qty
            p.save(update_fields=['reserved'])
            _move(p, Movement.RESERVE, order, key, session, d_res=qty)
            if probe:
                probe.ev('write', sku=sku, value=p.reserved, detail=f'резерв +{qty}')
        if probe:
            probe.ev('commit', order=order.number)
    return 201, order_payload(order)


# ── Выдача и отмена ──────────────────────────────────────────────────────────────────────────────────────────

def issue(order_id, op_key=None, raw_lines=None, session='', probe=None):
    """Выдать весь остаток резерва (`raw_lines=None`) или часть. Повтор `op_key` склад не меняет."""
    merged = None
    if raw_lines is not None:
        merged, errors = parse_lines(raw_lines)
        if errors:
            return 400, {'error': 'validation', 'fields': errors}
    h = lines_hash(merged) if merged is not None else 'ALL'
    op_key = (str(op_key).strip()[:80] if op_key else '') or None
    with transaction.atomic():
        if probe:
            probe.ev('lock')
        order = Order.objects.select_for_update().filter(pk=order_id).first()
        if order is None:
            return 404, {'error': 'not_found', 'message': 'Заказ не найден'}
        if op_key:
            done = Operation.objects.filter(order=order, kind=Operation.ISSUE, op_key=op_key).first()
            if done:
                if probe:
                    probe.ev('replay', order=order.number, detail=f'операция {op_key} уже выполнена')
                if done.request_hash == h:
                    return 200, order_payload(order, replayed=True)
                return 409, {'error': 'key_conflict', 'order_id': order.id,
                             'message': f'Операция {op_key} уже выполнена с другим составом'}
        if order.status == Order.CANCELLED:
            return 409, {'error': 'cancelled', 'message': 'Заказ отменён — выдавать нечего'}
        lines = {l.product_id: l for l in order.lines.select_related('product')}
        locked = _locked_products(lines)
        requested = (merged if merged is not None
                     else {sku: l.remaining for sku, l in lines.items() if l.remaining > 0})
        if not requested:
            return 200, order_payload(order, noop=True)
        over = [{'sku': sku, 'requested': qty, 'remaining': lines[sku].remaining if sku in lines else 0}
                for sku, qty in requested.items() if sku not in lines or qty > lines[sku].remaining]
        if over:
            return 409, {'error': 'over_issue', 'lines': over,
                         'message': 'Больше остатка по заказу — операция отклонена целиком'}
        for sku, qty in requested.items():
            line = lines[sku]
            p = locked[sku]
            if probe:
                probe.ev('read', sku=sku, value=line.remaining)
            p.on_hand -= qty
            p.reserved -= qty
            p.save(update_fields=['on_hand', 'reserved'])
            line.issued += qty
            line.save(update_fields=['issued'])
            _move(p, Movement.ISSUE, order, op_key, session, d_on=-qty, d_res=-qty)
            if probe:
                probe.ev('write', sku=sku, value=p.on_hand, detail=f'выдано {qty}')
        order.status = (Order.ISSUED if all(l.remaining == 0 for l in lines.values()) else Order.PARTIAL)
        order.save(update_fields=['status'])
        if op_key:
            Operation.objects.create(order=order, kind=Operation.ISSUE, op_key=op_key, request_hash=h)
        if probe:
            probe.ev('commit', order=order.number)
    return 200, order_payload(order)


def cancel(order_id, op_key=None, session='', probe=None):
    """Отменить заказ: освободить невыданный резерв. Повтор отмены ничего не меняет."""
    with transaction.atomic():
        if probe:
            probe.ev('lock')
        order = Order.objects.select_for_update().filter(pk=order_id).first()
        if order is None:
            return 404, {'error': 'not_found', 'message': 'Заказ не найден'}
        if order.status == Order.CANCELLED:
            if probe:
                probe.ev('replay', order=order.number, detail='уже отменён')
            return 200, order_payload(order, replayed=True)
        if order.status == Order.ISSUED:
            return 409, {'error': 'already_issued', 'message': 'Заказ выдан полностью — освобождать нечего'}
        cancel_lines = list(order.lines.select_related('product'))
        locked = _locked_products(l.product_id for l in cancel_lines)
        for line in cancel_lines:
            rest = line.remaining
            if rest <= 0:
                continue
            p = locked[line.product_id]
            p.reserved -= rest
            p.save(update_fields=['reserved'])
            _move(p, Movement.CANCEL, order, op_key, session, d_res=-rest)
            if probe:
                probe.ev('write', sku=p.sku, value=p.reserved, detail=f'резерв −{rest}')
        order.status = Order.CANCELLED
        order.save(update_fields=['status'])
        if op_key:
            Operation.objects.get_or_create(order=order, kind=Operation.CANCEL, op_key=op_key)
        if probe:
            probe.ev('commit', order=order.number)
    return 200, order_payload(order)


# ── Склад целиком ────────────────────────────────────────────────────────────────────────────────────────────

def original_seed_rows():
    """Таблица кейса из seed.json — «исходный пример», его не теряем."""
    return json.loads(settings.SEED_FILE.read_text(encoding='utf-8'))['products']


def seed_rows():
    """Исходные данные склада: изменённые жюри (`SeedRow`), иначе таблица кейса."""
    rows = [{'sku': r.sku, 'name': r.name, 'on_hand': r.on_hand, 'price': r.price}
            for r in SeedRow.objects.order_by('position', 'sku')]
    return rows or original_seed_rows()


# ── Исходные данные меняет жюри ──────────────────────────────────────────────────────────────────────────────
# Задание: «жюри сможет изменить входные значения и повторить сценарий. Можно дополнить набор своими учебными
# записями, сохранив исходный пример». Применение = «Чистый склад» с новыми данными: заказы и журнал очищаются.

SKU_RE = re.compile(r'^[A-Z0-9-]{1,20}$')
MAX_SEED_ROWS = 50


def _as_count(value, limit):
    """Целое от 0 до limit: число или строка из цифр (`isdecimal`, как у количества — «²» не пройдёт)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, str) and value.strip().isdecimal():
        value = int(value.strip())
    return value if isinstance(value, int) and 0 <= value <= limit else None


def parse_seed(raw):
    """Строки исходных данных → (строки, {поле: ошибка})."""
    if not isinstance(raw, list) or not raw:
        return [], {'rows': 'Добавьте хотя бы один товар'}
    if len(raw) > MAX_SEED_ROWS:
        return [], {'rows': f'Не больше {MAX_SEED_ROWS} товаров'}
    errors, rows, seen = {}, [], set()
    for i, r in enumerate(raw):
        if not isinstance(r, dict):
            errors[f'rows.{i}'] = 'Строка: SKU, название, цена, на складе'
            continue
        sku = str(r.get('sku') or '').strip().upper()
        name = str(r.get('name') or '').strip()
        price, on_hand = _as_count(r.get('price'), 1_000_000_000), _as_count(r.get('on_hand'), 1_000_000)
        if not SKU_RE.match(sku):
            errors[f'rows.{i}.sku'] = 'SKU: латиница, цифры и «-», до 20 символов'
        elif sku in seen:
            errors[f'rows.{i}.sku'] = f'SKU {sku} уже есть выше'
        seen.add(sku)
        if not name or len(name) > 120:
            errors[f'rows.{i}.name'] = 'Название: от 1 до 120 символов'
        if price is None:
            errors[f'rows.{i}.price'] = 'Цена — целое число от 0'
        if on_hand is None:
            errors[f'rows.{i}.on_hand'] = 'На складе — целое число от 0'
        rows.append({'sku': sku, 'name': name, 'price': price, 'on_hand': on_hand})
    missing = [r['sku'] for r in original_seed_rows() if r['sku'] not in seen]
    if missing:
        errors['rows'] = f'Исходные {", ".join(missing)} удалять нельзя — можно менять количество и цену'
    return rows, errors


def seed_payload(products=None):
    out = {'rows': seed_rows(), 'custom': SeedRow.objects.exists(), 'original': original_seed_rows()}
    if products is not None:
        out['products'] = products
    return out


def set_seed(raw_rows):
    """Применить исходные данные жюри и начать с чистого склада: (код, ответ). Ошибка ввода ничего не меняет."""
    rows, errors = parse_seed(raw_rows)
    if errors:
        return 400, {'error': 'validation', 'fields': errors}
    with transaction.atomic():
        SeedRow.objects.all().delete()
        SeedRow.objects.bulk_create([SeedRow(position=i, **r) for i, r in enumerate(rows)])
        products = reset()
    return 200, seed_payload(products)


def restore_seed():
    """Вернуть таблицу кейса (N1, P1, F1) и начать с чистого склада."""
    with transaction.atomic():
        SeedRow.objects.all().delete()
        products = reset()
    return 200, seed_payload(products)


def reset():
    """Чистая копия склада из seed.json: заказы, операции и журнал удаляются."""
    rows = seed_rows()
    with transaction.atomic():
        Movement.objects.all().delete()
        Operation.objects.all().delete()
        OrderLine.objects.all().delete()
        Order.objects.all().delete()
        Product.objects.exclude(sku__in=[r['sku'] for r in rows]).delete()
        # id заказов и журнала тоже с единицы — на защите «заказ 1» после сброса, а не «заказ 37».
        tables = [m._meta.db_table for m in (Movement, Operation, OrderLine, Order)]
        if connection.vendor == 'sqlite':
            with connection.cursor() as cur:
                cur.execute(f"DELETE FROM sqlite_sequence WHERE name IN ({','.join(['%s'] * len(tables))})", tables)
        elif _pg():
            with connection.cursor() as cur:
                for sql in connection.ops.sequence_reset_by_name_sql(
                        no_style(), [{'table': name, 'column': 'id'} for name in tables]):
                    cur.execute(sql)
        for i, r in enumerate(rows):
            p, _ = Product.objects.update_or_create(
                sku=r['sku'], defaults={'name': r['name'], 'price': r['price'], 'on_hand': r['on_hand'],
                                        'reserved': 0, 'position': i})
            _move(p, Movement.RESET, note='исходный склад')
    return products_payload()


def check():
    """Сверка: резерв SKU = сумма невыданного по активным заказам; остаток не меньше резерва и не меньше нуля."""
    active = {}
    for l in OrderLine.objects.filter(order__status__in=Order.ACTIVE):
        active[l.product_id] = active.get(l.product_id, 0) + l.remaining
    rows = []
    for p in Product.objects.all():
        s = active.get(p.sku, 0)
        rows.append({'sku': p.sku, 'on_hand': p.on_hand, 'reserved': p.reserved, 'sum_active': s,
                     'ok': p.reserved == s and 0 <= p.reserved <= p.on_hand})
    return {'ok': all(r['ok'] for r in rows), 'skus': rows}


def journal(sku=None, order=None, limit=500, after=None):
    """Журнал, новые сверху. `after` — только события новее этого id и по порядку (лента уведомлений: второй менеджер
    зарезервировал, товар закончился и т. п.)."""
    qs = Movement.objects.select_related('order', 'product')
    if sku:
        qs = qs.filter(product_id=str(sku).upper())
    if order:
        qs = qs.filter(order_id=order)
    if after not in (None, ''):
        qs = qs.filter(id__gt=int(after)).order_by('id')
    return [{'id': m.id, 'at': m.at.isoformat(), 'order_id': m.order_id,
             'order_number': m.order.number if m.order_id else '', 'op': m.op, 'op_label': m.get_op_display(),
             'op_key': m.op_key, 'session': m.session, 'sku': m.product_id, 'd_on_hand': m.d_on_hand,
             'd_reserved': m.d_reserved, 'on_hand_after': m.on_hand_after, 'reserved_after': m.reserved_after,
             'available_after': m.on_hand_after - m.reserved_after, 'note': m.note} for m in qs[:limit]]
