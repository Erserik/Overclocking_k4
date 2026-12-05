"""Исходные данные склада меняет жюри (задание: «жюри сможет изменить входные значения и повторить сценарий. Можно
дополнить набор своими учебными записями, сохранив исходный пример»; на защите — «измените одно условие»)."""
import pytest
from rest_framework.test import APIClient

from stock import services

ORIGINAL = [{'sku': 'N1', 'name': 'Блокнот', 'price': 1200, 'on_hand': 5},
            {'sku': 'P1', 'name': 'Набор ручек', 'price': 800, 'on_hand': 3},
            {'sku': 'F1', 'name': 'Папка', 'price': 600, 'on_hand': 2}]
STAPLER = {'sku': 'Z9', 'name': 'Степлер', 'price': 450, 'on_hand': 4}


@pytest.fixture(autouse=True)
def clean(db):
    services.restore_seed()


def stock():
    return {p['sku']: (p['on_hand'], p['reserved'], p['available']) for p in services.products_payload()}


def test_jury_changes_input_and_adds_own_product():
    rows = [dict(ORIGINAL[0], on_hand=6), ORIGINAL[1], ORIGINAL[2],
            {'sku': 'z9', 'name': 'Степлер', 'price': '450', 'on_hand': '4'}]
    code, body = services.set_seed(rows)
    assert code == 200 and body['custom'] is True
    assert stock() == {'N1': (6, 0, 6), 'P1': (3, 0, 3), 'F1': (2, 0, 2), 'Z9': (4, 0, 4)}
    assert services.confirm([{'sku': 'Z9', 'qty': 3}, {'sku': 'N1', 'qty': 6}], 'k')[0] == 201
    assert stock()['Z9'] == (4, 3, 1) and stock()['N1'] == (6, 6, 0)
    services.reset()                                         # «Чистый склад» — к новым исходным данным
    assert stock()['N1'] == (6, 0, 6) and stock()['Z9'] == (4, 0, 4)


def test_restore_returns_case_table():
    services.set_seed(ORIGINAL + [STAPLER])
    code, body = services.restore_seed()
    assert code == 200 and body['custom'] is False
    assert stock() == {'N1': (5, 0, 5), 'P1': (3, 0, 3), 'F1': (2, 0, 2)}


@pytest.mark.parametrize('rows, field', [
    ([dict(ORIGINAL[0], on_hand=-1), ORIGINAL[1], ORIGINAL[2]], 'rows.0.on_hand'),
    ([dict(ORIGINAL[0], price='²'), ORIGINAL[1], ORIGINAL[2]], 'rows.0.price'),
    (ORIGINAL + [dict(ORIGINAL[0], name='Дубль')], 'rows.3.sku'),
    (ORIGINAL + [{'sku': 'Z 9', 'name': 'Степлер', 'price': 1, 'on_hand': 1}], 'rows.3.sku'),
    (ORIGINAL + [dict(STAPLER, name='  ')], 'rows.3.name'),
    (ORIGINAL[:2], 'rows'),                                  # исходный F1 удалять нельзя
])
def test_invalid_seed_changes_nothing(rows, field):
    assert services.confirm([{'sku': 'N1', 'qty': 1}], 'before')[0] == 201
    before = stock()
    code, body = services.set_seed(rows)
    assert code == 400 and field in body['fields'], body
    assert stock() == before                                 # последний корректный результат сохранён


def test_seed_api_requires_login(django_user_model):
    c = APIClient()
    assert c.get('/api/seed/').status_code == 401
    c.force_login(django_user_model.objects.create_user('t', password='test-pass-123'))
    assert c.get('/api/seed/').json()['rows'] == ORIGINAL
    r = c.put('/api/seed/', {'rows': ORIGINAL + [STAPLER]}, format='json')
    assert r.status_code == 200 and [p['sku'] for p in r.json()['products']] == ['N1', 'P1', 'F1', 'Z9']
    assert c.delete('/api/seed/').json()['custom'] is False
