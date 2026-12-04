"""Обязательное испытание: два менеджера и последний товар + потерянный ответ (docs/CASE.md)."""
import pytest

from stock import experiment, modes, services

X = [{'sku': 'N1', 'qty': 4}, {'sku': 'P1', 'qty': 1}]
Y = [{'sku': 'N1', 'qty': 3}, {'sku': 'F1', 'qty': 1}]


def available():
    return {p['sku']: p['available'] for p in services.products_payload()}


def on_hand():
    return {p['sku']: p['on_hand'] for p in services.products_payload()}


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('order', ['xy', 'yx', 'together'])
def test_exactly_one_order_wins_in_mode_c(order):
    services.reset()
    results, log = modes.run_pair('C', [{'op': 'confirm', 'lines': X, 'key': 'rx'}],
                                  [{'op': 'confirm', 'lines': Y, 'key': 'ry'}], order)
    wins = [s for s in ('X', 'Y') if results[s][0]['ok']]
    assert len(wins) == 1
    if order == 'xy':
        assert wins == ['X']
    if order == 'yx':
        assert wins == ['Y']
    expected = {'X': {'N1': 1, 'P1': 2, 'F1': 2}, 'Y': {'N1': 2, 'P1': 3, 'F1': 1}}[wins[0]]
    assert available() == expected
    assert on_hand() == {'N1': 5, 'P1': 3, 'F1': 2}                     # физические остатки прежние
    assert services.check()['ok'] and modes.oversold() == []           # проигравший резерва не оставил


@pytest.mark.django_db(transaction=True)
def test_lost_response_same_key_returns_same_id():
    services.reset()
    _, first = services.confirm(X, 'lost-K', 'Менеджер 1')
    code, again = services.confirm(X, 'lost-K', 'Менеджер 1')
    assert code == 200 and again['id'] == first['id'] and again['replayed']
    assert available() == {'N1': 1, 'P1': 2, 'F1': 2}
    code, conflict = services.confirm(Y, 'lost-K', 'Менеджер 1')
    assert code == 409 and conflict['error'] == 'key_conflict'
    assert services.check()['ok']


@pytest.mark.django_db(transaction=True)
def test_mode_b_double_sells_when_reads_meet():
    services.reset()
    results, log = modes.run_pair('B', [{'op': 'confirm', 'lines': X, 'key': 'bx'}],
                                  [{'op': 'confirm', 'lines': Y, 'key': 'by'}], 'together')
    assert results['X'][0]['ok'] and results['Y'][0]['ok']             # оба «прошли»
    assert modes.oversold() == [{'sku': 'N1', 'short': 2}]              # обещано на 2 блокнота больше
    reads = [e for e in log if e['event'] == 'read' and e['sku'] == 'N1']
    assert [e['value'] for e in reads] == [5, 5]                        # оба прочитали один остаток


@pytest.mark.django_db(transaction=True)
def test_experiment_c_is_always_correct():
    data = experiment.run_all(write=False)
    by = {s['mode']: s for s in data['summary']}
    assert by['C']['correct'] == 12 and by['C']['max_deficit'] == 0 and by['C']['duplicates'] == 0
    assert by['B']['correct'] < 12 and by['A']['correct'] < 12
    assert data['failure_B'] is not None
