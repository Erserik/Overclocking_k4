"""Контрольные прогоны жюри из кейса — один в один (docs/CASE.md, «Частичная выдача заказа»)."""
import pytest
from rest_framework.test import APIClient

from stock import services
from stock.models import Movement

X = [{'sku': 'N1', 'qty': 3}, {'sku': 'P1', 'qty': 2}]
Y = [{'sku': 'F1', 'qty': 1}, {'sku': 'P1', 'qty': 2}]


def stock():
    return {p['sku']: (p['on_hand'], p['reserved'], p['available']) for p in services.products_payload()}


@pytest.fixture(autouse=True)
def clean(db):
    services.reset()


def test_x_total_5200_and_available_after_confirm():
    code, order = services.confirm(X, 'kx', 'Менеджер 1')
    assert code == 201 and order['status'] == 'reserved' and order['total'] == 5200
    s = stock()
    assert s['N1'] == (5, 3, 2) and s['P1'] == (3, 2, 1) and s['F1'] == (2, 0, 2)   # физический остаток прежний


def test_y_deficit_one_p1_while_x_active_nothing_reserved():
    services.confirm(X, 'kx')
    code, body = services.confirm(Y, 'ky')
    assert code == 409 and body['error'] == 'deficit'
    assert body['deficits'] == [{'sku': 'P1', 'name': 'Набор ручек', 'requested': 2, 'available': 1, 'short': 1}]
    s = stock()
    assert s['F1'] == (2, 0, 2) and s['P1'] == (3, 2, 1)                            # у F1 доступны обе единицы
    assert services.check()['ok']


def test_cancel_x_confirm_y_issue_twice():
    _, x = services.confirm(X, 'kx')
    code, _ = services.cancel(x['id'])
    assert code == 200 and stock() == {'N1': (5, 0, 5), 'P1': (3, 0, 3), 'F1': (2, 0, 2)}
    code, y = services.confirm(Y, 'ky')
    assert code == 201
    code, first = services.issue(y['id'])
    assert code == 200 and first['status'] == 'issued'
    code, second = services.issue(y['id'])                                           # второе нажатие
    assert code == 200 and second.get('noop')
    assert stock() == {'N1': (5, 0, 5), 'P1': (1, 0, 1), 'F1': (1, 0, 1)}
    assert Movement.objects.filter(op=Movement.ISSUE).count() == 2                     # списали один раз


def test_partial_issue_e1_repeat_and_cancel_rest():
    _, x = services.confirm(X, 'kx')
    e1 = [{'sku': 'N1', 'qty': 1}, {'sku': 'P1', 'qty': 1}]
    code, after = services.issue(x['id'], 'E1', e1)
    assert code == 200 and after['status'] == 'partially_issued'
    assert stock()['N1'] == (4, 2, 2) and stock()['P1'] == (2, 1, 1)                  # в резерве X: N1=2, P1=1
    code, again = services.issue(x['id'], 'E1', e1)                                   # повтор E1
    assert code == 200 and again['replayed']
    assert stock()['N1'] == (4, 2, 2) and stock()['P1'] == (2, 1, 1)
    code, _ = services.cancel(x['id'])
    assert code == 200
    assert stock() == {'N1': (4, 0, 4), 'P1': (2, 0, 2), 'F1': (2, 0, 2)}
    # История объясняет каждое изменение: резерв +3/+2, выдача −1/−1, отмена невыданного −2/−1.
    rows = [(m.op, m.product_id, m.d_on_hand, m.d_reserved)
            for m in Movement.objects.filter(order_id=x['id']).order_by('id')]
    assert rows == [('reserve', 'N1', 0, 3), ('reserve', 'P1', 0, 2), ('issue', 'N1', -1, -1),
                    ('issue', 'P1', -1, -1), ('cancel', 'N1', 0, -2), ('cancel', 'P1', 0, -1)]
    assert services.check()['ok']


def test_same_sku_merged_before_check():
    code, order = services.confirm([{'sku': 'N1', 'qty': 2}, {'sku': 'n1', 'qty': '1'}], 'km')
    assert code == 201 and [(l['sku'], l['ordered']) for l in order['lines']] == [('N1', 3)]


@pytest.mark.parametrize('qty', [0, -1, 1.5, 'abc', '²', None, True])
def test_quantity_must_be_positive_integer(qty):
    code, body = services.confirm([{'sku': 'N1', 'qty': qty}], 'kq')
    assert code == 400 and body['fields'] == {'lines.0.qty': 'Целое число больше 0'}
    assert stock()['N1'] == (5, 0, 5)


def test_unknown_sku_and_empty_order():
    assert services.confirm([{'sku': 'Z9', 'qty': 1}], 'kz')[1]['fields'] == {'lines.0.sku': 'Нет товара Z9'}
    assert services.confirm([], 'ke')[1]['fields'] == {'lines': 'Добавьте хотя бы одну позицию'}


def test_over_issue_rejected_whole():
    _, x = services.confirm(X, 'kx')
    code, body = services.issue(x['id'], 'E9', [{'sku': 'N1', 'qty': 1}, {'sku': 'P1', 'qty': 3}])
    assert code == 409 and body['error'] == 'over_issue'
    assert stock()['N1'] == (5, 3, 2) and stock()['P1'] == (3, 2, 1)                  # и N1 не тронули


def test_key_replay_and_conflict():
    _, a = services.confirm(X, 'K')
    code, b = services.confirm(X, 'K')
    assert code == 200 and b['replayed'] and b['id'] == a['id']
    code, c = services.confirm(Y, 'K')
    assert code == 409 and c['error'] == 'key_conflict' and c['order_id'] == a['id']
    assert stock()['N1'] == (5, 3, 2)


def test_physical_vs_available_check_comparison():
    """Сравнение кейса: по физическому остатку обещали бы сверх наличия, по доступному — нет."""
    services.confirm(X, 'kx')
    # Проверка по физическому остатку пропустила бы Y (P1: 2 ≤ 3) — обещано сверх наличия 1 шт.
    p1 = stock()['P1']
    assert 2 <= p1[0] and 2 > p1[2]
    assert services.confirm(Y, 'ky')[0] == 409


def test_journal_after_returns_new_events_in_order():
    last = services.journal()[0]['id']
    services.confirm(X, 'kx', 'Менеджер 2')
    new = services.journal(after=last)
    assert [(e['op'], e['sku'], e['session']) for e in new] == [('reserve', 'N1', 'Менеджер 2'),
                                                               ('reserve', 'P1', 'Менеджер 2')]
    assert services.journal(after=new[-1]['id']) == []


def test_journal_after_must_be_a_number(django_user_model):
    """«²» для isdigit() — цифра, а int() на нём падает: лента отвечала 500 вместо понятной ошибки."""
    c = APIClient(raise_request_exception=False)
    c.force_login(django_user_model.objects.create_user('t', password='test-pass-123'))
    for bad in ('abc', '²'):
        r = c.get('/api/journal/', {'after': bad})
        assert r.status_code == 400, (bad, r.status_code)
        assert r.json()['fields'] == {'after': 'Номер события — целое число'}


def test_numbers_restart_after_reset():
    services.confirm([{'sku': 'N1', 'qty': 1}], 'a')
    services.confirm([{'sku': 'N1', 'qty': 1}], 'b')
    services.reset()
    _, first = services.confirm([{'sku': 'N1', 'qty': 1}], 'c')
    _, second = services.confirm([{'sku': 'P1', 'qty': 1}], 'd')
    assert (first['number'], second['number']) == ('З-0001', 'З-0002')
