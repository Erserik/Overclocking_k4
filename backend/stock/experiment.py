"""Сравнительный эксперимент кейса: «Выдержит ли склад повторные запросы из двух сеансов?».

4 сценария × 3 порядка (X перед Y, Y перед X, общий сигнал) = 12 прогонов на режим, режимы A/B/C. Перед каждым
прогоном — исходный склад. Эталон (`reference`) перебирает допустимые последовательные порядки команд; прогон верный,
если итог по складу и заказам совпал хотя бы с одним из них. Метрики режима: верных прогонов из 12, максимальный
дефицит (обещано сверх наличия, шт), повторные применения одного запроса (лишний резерв или лишнее списание).
"""
import csv
import json
import time
from collections import Counter

from django.conf import settings

from . import modes, reference, services
from .models import Movement, Order, Product

N1_4_P1_1 = [{'sku': 'N1', 'qty': 4}, {'sku': 'P1', 'qty': 1}]
N1_3_F1_1 = [{'sku': 'N1', 'qty': 3}, {'sku': 'F1', 'qty': 1}]

SCENARIOS = [
    {'id': 'S1', 'name': 'Конкурирующие заказы на один SKU',
     'note': 'X = 4×N1 + 1×P1, Y = 3×N1 + 1×F1: блокнотов 5, просят 7 — успешен ровно один',
     'setup': [],
     'x': [{'op': 'confirm', 'lines': N1_4_P1_1, 'key': 'S1-X'}],
     'y': [{'op': 'confirm', 'lines': N1_3_F1_1, 'key': 'S1-Y'}]},
    {'id': 'S2', 'name': 'Составной заказ с дефицитом последней строки',
     'note': 'X = 2×N1 + 2×P1, Y = 1×F1 + 2×P1: ручек 3 — проигравший не оставляет резерва ни по одной строке',
     'setup': [],
     'x': [{'op': 'confirm', 'lines': [{'sku': 'N1', 'qty': 2}, {'sku': 'P1', 'qty': 2}], 'key': 'S2-X'}],
     'y': [{'op': 'confirm', 'lines': [{'sku': 'F1', 'qty': 1}, {'sku': 'P1', 'qty': 2}], 'key': 'S2-Y'}]},
    {'id': 'S3', 'name': 'Повтор после потери ответа',
     'note': 'X подтверждает 3×N1 + 1×P1 с ключом K, ответ потерян — Y повторяет тот же запрос с тем же K',
     'setup': [],
     'x': [{'op': 'confirm', 'lines': [{'sku': 'N1', 'qty': 3}, {'sku': 'P1', 'qty': 1}], 'key': 'S3-K'}],
     'y': [{'op': 'confirm', 'lines': [{'sku': 'N1', 'qty': 3}, {'sku': 'P1', 'qty': 1}], 'key': 'S3-K'}]},
    {'id': 'S4', 'name': 'Частичная выдача с последующей отменой остатка',
     'note': 'Заказ 3×N1 + 2×P1. X выдаёт E1 = 1×N1 + 1×P1; Y повторяет E1 (ответ потерян) и отменяет остаток',
     'setup': [{'op': 'confirm', 'lines': [{'sku': 'N1', 'qty': 3}, {'sku': 'P1', 'qty': 2}], 'key': 'S4-SETUP'}],
     'x': [{'op': 'issue', 'order': 'setup', 'op_key': 'E1',
            'lines': [{'sku': 'N1', 'qty': 1}, {'sku': 'P1', 'qty': 1}]}],
     'y': [{'op': 'issue', 'order': 'setup', 'op_key': 'E1',
            'lines': [{'sku': 'N1', 'qty': 1}, {'sku': 'P1', 'qty': 1}]},
           {'op': 'cancel', 'order': 'setup'}]},
]

ORDER_LABEL = {'xy': 'X перед Y', 'yx': 'Y перед X', 'together': 'общий сигнал'}


def db_signature():
    products = {p.sku: (p.on_hand, p.reserved) for p in Product.objects.all()}
    orders = [(o.status, {l.product_id: (l.ordered, l.issued) for l in o.lines.all()})
              for o in Order.objects.prefetch_related('lines')]
    return reference.signature_of(products, orders)


def duplicates():
    """Повторные применения одного запроса: лишние заказы с тем же ключом + лишние выдачи той же операции."""
    keys = Counter()
    for o in Order.objects.all():
        k = o.key or (o.request_hash[6:] if o.request_hash.startswith('naive:') else '')
        if k:
            keys[k] += 1
    extra = sum(n - 1 for n in keys.values() if n > 1)
    per_op = Counter((m.order_id, m.op_key, m.product_id)
                     for m in Movement.objects.filter(op=Movement.ISSUE).exclude(op_key=''))
    ops = {}
    for (order_id, op_key, _sku), n in per_op.items():
        ops[(order_id, op_key)] = max(ops.get((order_id, op_key), 0), n)
    extra += sum(n - 1 for n in ops.values() if n > 1)
    return extra


def run_one(scenario, mode, order):
    seed = services.seed_rows()
    expected = reference.acceptable(seed, scenario['setup'], scenario['x'], scenario['y'])
    services.reset()
    ctx = {'orders': {}}
    for cmd in scenario['setup']:
        code, payload = services.confirm(cmd['lines'], cmd.get('key'), 'setup')
        ctx['orders']['setup'] = payload['id']
    t = time.perf_counter()
    results, log = modes.run_pair(mode, scenario['x'], scenario['y'], order, ctx)
    ms = round((time.perf_counter() - t) * 1000, 1)
    sig = db_signature()
    over = modes.oversold()
    deficit = max((o['short'] for o in over), default=0)
    dup = duplicates()
    ok = sig in expected and services.check()['ok']
    return {
        'scenario': scenario['id'], 'scenario_name': scenario['name'], 'mode': mode, 'order': order,
        'order_label': ORDER_LABEL[order],
        'expected': ' или '.join(sorted({reference.describe(s) for s in expected})),
        'actual': reference.describe(sig), 'correct': ok, 'deficit': deficit, 'duplicates': dup, 'time_ms': ms,
        'responses': {s: [f'{r["op"]}:{r["code"]}{" replay" if r["replayed"] else ""}' for r in rs]
                      for s, rs in results.items()},
        'log': log,
    }


def run_all(write=True):
    rows = []
    for mode in modes.MODES:
        for sc in SCENARIOS:
            for order in modes.ORDERS:
                rows.append(run_one(sc, mode, order))
    summary = []
    for mode in modes.MODES:
        mine = [r for r in rows if r['mode'] == mode]
        summary.append({'mode': mode, 'correct': sum(r['correct'] for r in mine), 'runs': len(mine),
                        'max_deficit': max(r['deficit'] for r in mine),
                        'duplicates': sum(r['duplicates'] for r in mine),
                        'time_ms': round(sum(r['time_ms'] for r in mine), 1)})
    failure = next((r for r in rows if r['mode'] == 'B' and not r['correct']), None)
    services.reset()
    data = {'summary': summary, 'rows': [{k: v for k, v in r.items() if k != 'log'} for r in rows],
            'failure_B': failure and {k: failure[k] for k in ('scenario', 'order', 'expected', 'actual', 'log')}}
    if write:
        _write(data)
    return data


def _write(data):
    out = settings.EXPERIMENT_DIR
    out.mkdir(parents=True, exist_ok=True)
    (out / 'results.json').write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding='utf-8')
    with open(out / 'results.csv', 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f)
        w.writerow(['сценарий', 'режим', 'порядок', 'ожидаемый итог', 'фактический итог', 'верно', 'дефицит',
                    'повторы', 'время, мс'])
        for r in data['rows']:
            w.writerow([f'{r["scenario"]} {r["scenario_name"]}', r['mode'], r['order_label'], r['expected'],
                        r['actual'], 'да' if r['correct'] else 'нет', r['deficit'], r['duplicates'], r['time_ms']])
    lines = ['# Эксперимент A/B/C — результаты', '',
             'Итог по складу: `SKU на складе/в резерве/доступно`, заказы: `статус: SKU заказано/выдано`.', '',
             '| Режим | Верных из 12 | Макс. дефицит, шт | Повторные применения | Время, мс |', '|---|---|---|---|---|']
    for s in data['summary']:
        lines.append(f'| {s["mode"]} | {s["correct"]} | {s["max_deficit"]} | {s["duplicates"]} | {s["time_ms"]} |')
    lines += ['', '| Сценарий | Режим | Порядок | Верно | Дефицит | Повторы | Фактический итог |', '|---|---|---|---|---|---|---|']
    for r in data['rows']:
        lines.append(f'| {r["scenario"]} | {r["mode"]} | {r["order_label"]} | {"да" if r["correct"] else "НЕТ"} | '
                     f'{r["deficit"]} | {r["duplicates"]} | {r["actual"]} |')
    if data.get('failure_B'):
        fb = data['failure_B']
        lines += ['', f'## Журнал сбоя режима B: {fb["scenario"]}, {ORDER_LABEL[fb["order"]]}', '',
                  f'Ожидалось: {fb["expected"]}', '', f'Получилось: {fb["actual"]}', '',
                  '| мс | Сеанс | Событие | SKU | Значение | Деталь |', '|---|---|---|---|---|---|']
        for e in fb['log']:
            lines.append(f'| {e["t_ms"]} | {e["session"]} | {e["event"]} | {e.get("sku", "")} | '
                         f'{e.get("value", "")} | {e.get("detail", e.get("order", ""))} |')
    (out / 'results.md').write_text('\n'.join(lines) + '\n', encoding='utf-8')
