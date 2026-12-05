"""PostgreSQL: блокировка по товару, а не на всю базу.

Заказы на разные SKU не ждут друг друга; на один SKU — ждут; параллельные заказы не получают один номер; повтор с тем
же ключом во время чужой записи — тот же заказ или конфликт, а не 500; выдача не затирает чужой резерв.
Запуск: `RESERVE_DB_ENGINE=postgresql python -m pytest tests/test_postgres.py`. На SQLite тесты пропускаются: там
запись одна на всю базу, и «параллельно» не бывает.
"""
import threading

import pytest
from django.db import connection

from stock import services
from stock.models import Product

pytestmark = [
    pytest.mark.skipif(connection.vendor != 'postgresql', reason='блокировка по товару — только PostgreSQL'),
    pytest.mark.django_db(transaction=True),
]


class Hold:
    """probe для services: на первом событии `event` (строки уже заблокированы) ждёт сигнала `release`."""

    def __init__(self, event):
        self.event, self.reached, self.release = event, threading.Event(), threading.Event()

    def ev(self, event, **kw):
        if event == self.event and not self.reached.is_set():
            self.reached.set()
            self.release.wait(10)


def start(fn, *args, **kwargs):
    """Запустить операцию в своём потоке (со своим соединением); результат — в out, исключение — тоже."""
    out = []

    def work():
        try:
            out.append(fn(*args, **kwargs))
        except Exception as e:  # noqa: BLE001 — исключение в потоке и есть провал теста
            out.append(('exception', repr(e)))
        finally:
            connection.close()

    t = threading.Thread(target=work)
    t.start()
    return t, out


def stock(sku):
    p = Product.objects.get(sku=sku)
    return p.on_hand, p.reserved


def test_order_on_other_sku_does_not_wait():
    services.reset()
    hold = Hold('read')
    ta, a = start(services.confirm, [{'sku': 'N1', 'qty': 1}], 'a', 'М1', probe=hold)
    assert hold.reached.wait(5)                              # М1 держит строку N1
    tb, b = start(services.confirm, [{'sku': 'F1', 'qty': 1}], 'b', 'М2')
    tb.join(3)
    finished_while_held = not tb.is_alive()
    hold.release.set()
    ta.join(10), tb.join(10)
    assert finished_while_held, 'заказ на F1 ждал, пока держат N1'
    assert a[0][0] == 201 and b[0][0] == 201


def test_order_on_same_sku_waits():
    services.reset()
    hold = Hold('read')
    ta, a = start(services.confirm, [{'sku': 'N1', 'qty': 4}], 'a', 'М1', probe=hold)
    assert hold.reached.wait(5)
    tb, b = start(services.confirm, [{'sku': 'N1', 'qty': 3}], 'b', 'М2')
    tb.join(1)
    waited = tb.is_alive()
    hold.release.set()
    ta.join(10), tb.join(10)
    assert waited, 'заказ на тот же SKU не ждал блокировки'
    assert a[0][0] == 201 and b[0][0] == 409 and b[0][1]['error'] == 'deficit'
    assert stock('N1') == (5, 4)


def test_parallel_orders_get_distinct_numbers():
    services.reset()
    hold = Hold('write')                                     # заказ М1 уже вставлен, но не зафиксирован
    ta, a = start(services.confirm, [{'sku': 'N1', 'qty': 1}], 'a', 'М1', probe=hold)
    assert hold.reached.wait(5)
    tb, b = start(services.confirm, [{'sku': 'F1', 'qty': 1}], 'b', 'М2')
    tb.join(3)
    hold.release.set()
    ta.join(10), tb.join(10)
    assert a[0][0] == 201 and b[0][0] == 201, (a, b)
    assert a[0][1]['number'] != b[0][1]['number']


@pytest.mark.parametrize('lines_b, expected', [
    ([{'sku': 'N1', 'qty': 1}], 200),                        # тот же состав — тот же заказ
    ([{'sku': 'F1', 'qty': 1}], 409),                        # другой состав — конфликт ключа
])
def test_same_key_during_foreign_write(lines_b, expected):
    services.reset()
    hold = Hold('write')
    ta, a = start(services.confirm, [{'sku': 'N1', 'qty': 1}], 'k', 'М1', probe=hold)
    assert hold.reached.wait(5)
    tb, b = start(services.confirm, lines_b, 'k', 'М2')
    tb.join(1)
    hold.release.set()
    ta.join(10), tb.join(10)
    assert a[0][0] == 201, a
    assert b[0][0] == expected, b
    assert b[0][1].get('id', b[0][1].get('order_id')) == a[0][1]['id']


def test_issue_does_not_overwrite_foreign_reserve():
    services.reset()
    code, order = services.confirm([{'sku': 'N1', 'qty': 2}], 'x', 'М1')
    assert code == 201
    hold = Hold('read')                                      # выдача прочитала строку и держит её
    ta, a = start(services.issue, order['id'], 'E1', None, 'М1', probe=hold)
    assert hold.reached.wait(5)
    tb, b = start(services.confirm, [{'sku': 'N1', 'qty': 1}], 'y', 'М2')
    tb.join(1)
    hold.release.set()
    ta.join(10), tb.join(10)
    assert a[0][0] == 200 and b[0][0] == 201, (a, b)
    assert stock('N1') == (3, 1)                             # выдано 2, в резерве — заказ М2
    assert services.check()['ok'], services.check()
