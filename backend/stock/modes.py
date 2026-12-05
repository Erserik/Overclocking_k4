"""Режимы обработки для «Арены» и эксперимента.

A — проверка только по физическому остатку (резервы других заказов не учитываются), запись отдельно;
B — проверка доступного остатка, но чтение и запись — разные шаги, между ними управляемая пауза (оба сеанса
    успевают прочитать один и тот же остаток); ключей повтора нет;
C — так работает приложение: вся операция одной транзакцией IMMEDIATE + ключи повтора (`services`).

`run_pair` выполняет команды двух сеансов X и Y в порядке `xy`, `yx` или `together` (общий сигнал старта) и
возвращает результаты и ленту событий «прочитал / пауза / записал / зафиксировал».
"""
import threading
import time

from django.db import connections, transaction
from django.db.models import F

from . import services
from .models import Movement, Order, OrderLine, Product

MODES = ('A', 'B', 'C')
ORDERS = ('xy', 'yx', 'together')


class Probe:
    """Лента событий сеанса + управляемая пауза после первого чтения (только для A и B в `together`)."""

    def __init__(self, session, log, t0, lock, read_barrier=None):
        self.session, self.log, self.t0, self.lock = session, log, t0, lock
        self.read_barrier = read_barrier
        self.pauses_left = 1 if read_barrier is not None else 0

    def ev(self, event, **kw):
        with self.lock:
            self.log.append({'t_ms': round((time.perf_counter() - self.t0) * 1000, 1), 'session': self.session,
                             'event': event, **kw})

    def after_read(self):
        if self.pauses_left <= 0:
            return
        self.pauses_left -= 1
        self.ev('pause', detail='ждёт, пока второй сеанс тоже прочитает остаток')
        try:
            self.read_barrier.wait(timeout=5)
        except threading.BrokenBarrierError:
            pass


# ── Наивные режимы A и B ─────────────────────────────────────────────────────────────────────────────────────

def naive_confirm(mode, raw_lines, key, session, probe):
    merged, errors = services.parse_lines(raw_lines)
    if errors:
        return 400, {'error': 'validation', 'fields': errors}
    products = {p.sku: p for p in Product.objects.filter(sku__in=merged)}
    limit = {s: (p.on_hand if mode == 'A' else p.available) for s, p in products.items()}
    for sku in merged:
        probe.ev('read', sku=sku, value=limit[sku])
    probe.after_read()
    deficits = [{'sku': s, 'name': products[s].name, 'requested': q, 'available': limit[s],
                 'short': q - max(limit[s], 0)} for s, q in merged.items() if q > limit[s]]
    if deficits:
        probe.ev('reject', detail=', '.join(f'{d["sku"]} не хватает {d["short"]}' for d in deficits))
        return 409, {'error': 'deficit', 'deficits': deficits}
    with transaction.atomic():
        # Ключ запроса наивные режимы НЕ проверяют — сохраняем его только для подсчёта повторов в эксперименте.
        order = Order.objects.create(**services._new_order_fields(), key=None, request_hash=f'naive:{key or ""}',
                                     session=session or '',
                                     total=sum(products[s].price * q for s, q in merged.items()))
        for sku, qty in merged.items():
            OrderLine.objects.create(order=order, product=products[sku], price=products[sku].price, ordered=qty)
            Product.objects.filter(sku=sku).update(reserved=F('reserved') + qty)
            p = Product.objects.get(sku=sku)
            services._move(p, Movement.RESERVE, order, key, session, d_res=qty)
            probe.ev('write', sku=sku, value=p.reserved, detail=f'резерв +{qty}')
        probe.ev('commit', order=order.number)
    return 201, services.order_payload(order)


def naive_issue(mode, order_id, op_key, raw_lines, session, probe):
    order = Order.objects.filter(pk=order_id).first()
    if order is None:
        return 404, {'error': 'not_found'}
    lines = {l.product_id: l for l in order.lines.select_related('product')}
    if raw_lines is None:
        merged = {s: l.remaining for s, l in lines.items() if l.remaining > 0}
    else:
        merged, errors = services.parse_lines(raw_lines)
        if errors:
            return 400, {'error': 'validation', 'fields': errors}
    limit = {s: (lines[s].product.on_hand if mode == 'A' else lines[s].remaining) for s in merged if s in lines}
    for sku in merged:
        probe.ev('read', sku=sku, value=limit.get(sku, 0))
    probe.after_read()
    over = [{'sku': s, 'requested': q, 'remaining': limit.get(s, 0)} for s, q in merged.items()
            if q > limit.get(s, 0)]
    if over:
        probe.ev('reject', detail='больше остатка')
        return 409, {'error': 'over_issue', 'lines': over}
    with transaction.atomic():
        for sku, qty in merged.items():
            Product.objects.filter(sku=sku).update(on_hand=F('on_hand') - qty, reserved=F('reserved') - qty)
            OrderLine.objects.filter(pk=lines[sku].pk).update(issued=F('issued') + qty)
            p = Product.objects.get(sku=sku)
            services._move(p, Movement.ISSUE, order, op_key, session, d_on=-qty, d_res=-qty)
            probe.ev('write', sku=sku, value=p.on_hand, detail=f'выдано {qty}')
        left = sum(l.ordered - l.issued for l in OrderLine.objects.filter(order=order))
        Order.objects.filter(pk=order.pk).update(status=Order.ISSUED if left <= 0 else Order.PARTIAL)
        probe.ev('commit', order=order.number)
    return 200, services.order_payload(order)


def naive_cancel(mode, order_id, session, probe):
    order = Order.objects.filter(pk=order_id).first()
    if order is None:
        return 404, {'error': 'not_found'}
    rest = {l.product_id: l.remaining for l in order.lines.all()}
    for sku, r in rest.items():
        probe.ev('read', sku=sku, value=r)
    probe.after_read()
    with transaction.atomic():
        for sku, r in rest.items():
            if r <= 0:
                continue
            Product.objects.filter(sku=sku).update(reserved=F('reserved') - r)
            p = Product.objects.get(sku=sku)
            services._move(p, Movement.CANCEL, order, '', session, d_res=-r)
            probe.ev('write', sku=sku, value=p.reserved, detail=f'резерв −{r}')
        Order.objects.filter(pk=order.pk).update(status=Order.CANCELLED)
        probe.ev('commit', order=order.number)
    return 200, services.order_payload(order)


# ── Запуск команд двух сеансов ───────────────────────────────────────────────────────────────────────────────

def run_command(mode, cmd, session, probe, ctx):
    """cmd: {'op': 'confirm', 'lines': [...], 'key': '…'} | {'op': 'issue', 'order': 'setup', 'op_key': 'E1',
    'lines': [...] | None} | {'op': 'cancel', 'order': 'setup'}."""
    op = cmd['op']
    if op == 'confirm':
        if mode == 'C':
            return services.confirm(cmd['lines'], cmd.get('key'), session, probe=probe)
        return naive_confirm(mode, cmd['lines'], cmd.get('key'), session, probe)
    order_id = ctx['orders'][cmd.get('order', 'setup')]
    if op == 'issue':
        if mode == 'C':
            return services.issue(order_id, cmd.get('op_key'), cmd.get('lines'), session, probe=probe)
        return naive_issue(mode, order_id, cmd.get('op_key'), cmd.get('lines'), session, probe)
    if op == 'cancel':
        if mode == 'C':
            return services.cancel(order_id, cmd.get('op_key'), session, probe=probe)
        return naive_cancel(mode, order_id, session, probe)
    raise ValueError(op)


def run_pair(mode, x_cmds, y_cmds, order, ctx=None):
    """Выполнить команды сеансов X и Y. → (результаты по сеансам, лента событий по времени)."""
    assert mode in MODES and order in ORDERS
    ctx = ctx or {'orders': {}}
    log, lock, t0 = [], threading.Lock(), time.perf_counter()
    results = {'X': [], 'Y': []}

    def worker(session, cmds, start_barrier=None, read_barrier=None):
        try:
            if start_barrier is not None:
                try:
                    start_barrier.wait(timeout=5)
                except threading.BrokenBarrierError:
                    pass
            probe = Probe(session, log, t0, lock, read_barrier if mode in ('A', 'B') else None)
            probe.ev('start')
            for cmd in cmds:
                code, payload = run_command(mode, cmd, session, probe, ctx)
                results[session].append({'op': cmd['op'], 'code': code, 'ok': code in (200, 201),
                                         'order_id': payload.get('id'),
                                         'order_number': payload.get('number'),
                                         'replayed': bool(payload.get('replayed')),
                                         'error': payload.get('error')})
        finally:
            connections.close_all()

    if order == 'together':
        start, reads = threading.Barrier(2), threading.Barrier(2)
        threads = [threading.Thread(target=worker, args=('X', x_cmds, start, reads)),
                   threading.Thread(target=worker, args=('Y', y_cmds, start, reads))]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    else:
        seq = [('X', x_cmds), ('Y', y_cmds)] if order == 'xy' else [('Y', y_cmds), ('X', x_cmds)]
        for session, cmds in seq:
            t = threading.Thread(target=worker, args=(session, cmds))
            t.start()
            t.join()
    log.sort(key=lambda e: e['t_ms'])
    return results, log


def oversold():
    """SKU, где обещано больше, чем лежит: резерв больше остатка (двойная продажа) или остаток ниже нуля."""
    out = []
    for p in Product.objects.all():
        short = max(p.reserved - p.on_hand, -p.on_hand, 0)
        if short:
            out.append({'sku': p.sku, 'short': short})
    return out
