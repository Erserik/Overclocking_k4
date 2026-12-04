"""Эталон эксперимента — отдельная модель склада БЕЗ базы и БЕЗ кода приложения.

По правилам кейса перебираются все допустимые последовательные порядки команд двух сеансов (внутри сеанса порядок
сохраняется) и собирается множество допустимых итогов: остатки и резервы по SKU, заказы со статусами, заказанным
и выданным. Прогон верный, если его итог совпал хотя бы с одним из них.
"""


class Model:
    def __init__(self, seed):
        self.p = {r['sku']: [r['on_hand'], 0] for r in seed}     # sku → [на складе, в резерве]
        self.orders = []                                           # {'key', 'hash', 'lines': {sku: [заказано, выдано]}, 'status'}
        self.ops = {}                                              # (номер заказа, вид, ключ) → состав

    @staticmethod
    def merge(lines):
        out = {}
        for l in lines or []:
            out[l['sku']] = out.get(l['sku'], 0) + int(l['qty'])
        return out

    def confirm(self, lines, key=None):
        merged = self.merge(lines)
        h = tuple(sorted(merged.items()))
        if key:
            for o in self.orders:
                if o['key'] == key:
                    return 'replay' if o['hash'] == h else 'conflict'
        if any(q > self.p[s][0] - self.p[s][1] for s, q in merged.items()):
            return 'deficit'
        for s, q in merged.items():
            self.p[s][1] += q
        self.orders.append({'key': key, 'hash': h, 'lines': {s: [q, 0] for s, q in merged.items()},
                            'status': 'reserved'})
        return 'ok'

    def issue(self, idx, op_key, lines=None):
        o = self.orders[idx]
        req = self.merge(lines) if lines is not None else None
        h = tuple(sorted(req.items())) if req is not None else 'ALL'
        if op_key and (idx, 'issue', op_key) in self.ops:
            return 'replay' if self.ops[(idx, 'issue', op_key)] == h else 'conflict'
        if o['status'] == 'cancelled':
            return 'cancelled'
        if req is None:
            req = {s: q - i for s, (q, i) in o['lines'].items() if q - i > 0}
        if not req:
            return 'noop'
        if any(s not in o['lines'] or q > o['lines'][s][0] - o['lines'][s][1] for s, q in req.items()):
            return 'over'
        for s, q in req.items():
            self.p[s][0] -= q
            self.p[s][1] -= q
            o['lines'][s][1] += q
        o['status'] = 'issued' if all(q == i for q, i in o['lines'].values()) else 'partially_issued'
        if op_key:
            self.ops[(idx, 'issue', op_key)] = h
        return 'ok'

    def cancel(self, idx):
        o = self.orders[idx]
        if o['status'] == 'cancelled':
            return 'replay'
        if o['status'] == 'issued':
            return 'issued'
        for s, (q, i) in o['lines'].items():
            self.p[s][1] -= q - i
        o['status'] = 'cancelled'
        return 'ok'

    def apply(self, cmd):
        if cmd['op'] == 'confirm':
            return self.confirm(cmd['lines'], cmd.get('key'))
        idx = 0 if cmd.get('order', 'setup') == 'setup' else int(cmd['order'])
        if cmd['op'] == 'issue':
            return self.issue(idx, cmd.get('op_key'), cmd.get('lines'))
        return self.cancel(idx)

    def signature(self):
        return signature_of(
            {s: (on, res) for s, (on, res) in self.p.items()},
            [(o['status'], {s: (q, i) for s, (q, i) in o['lines'].items()}) for o in self.orders])


def signature_of(products, orders):
    """Итог для сравнения: остатки по SKU и заказы (статус + строки «заказано/выдано»), без номеров заказов."""
    prod = tuple(sorted((s, on, res) for s, (on, res) in products.items()))
    ords = tuple(sorted((st, tuple(sorted((s, q, i) for s, (q, i) in lines.items()))) for st, lines in orders))
    return prod, ords


def interleavings(n_x, n_y):
    """Все порядки команд двух сеансов с сохранением порядка внутри сеанса: ('X', i) / ('Y', j)."""
    if n_x == 0:
        yield [('Y', j) for j in range(n_y)]
        return
    if n_y == 0:
        yield [('X', i) for i in range(n_x)]
        return
    for rest in interleavings(n_x - 1, n_y):
        yield [('X', 0)] + [(s, i + 1 if s == 'X' else i) for s, i in rest]
    for rest in interleavings(n_x, n_y - 1):
        yield [('Y', 0)] + [(s, i + 1 if s == 'Y' else i) for s, i in rest]


def acceptable(seed, setup, x_cmds, y_cmds):
    """Множество допустимых итогов сценария и сами порядки (для отчёта)."""
    out = {}
    for order in interleavings(len(x_cmds), len(y_cmds)):
        m = Model(seed)
        for cmd in setup:
            m.apply(cmd)
        for session, i in order:
            m.apply((x_cmds if session == 'X' else y_cmds)[i])
        out.setdefault(m.signature(), ' → '.join(f'{s}{i + 1}' for s, i in order))
    return out


def describe(sig):
    prod, ords = sig
    stock = ' · '.join(f'{s} {on}/{res}/{on - res}' for s, on, res in prod)
    orders = '; '.join(f'{st}: ' + ', '.join(f'{s} {q}/{i}' for s, q, i in lines) for st, lines in ords) or 'нет заказов'
    return f'{stock} | {orders}'
