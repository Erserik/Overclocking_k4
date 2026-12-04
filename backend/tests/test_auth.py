"""Вход на сайт: без сессии API закрыт (401, без окна Basic), вход/выход, CSRF на изменяющих запросах."""
import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from stock import services


@pytest.fixture
def user(db):
    services.reset()
    return get_user_model().objects.create_user('jury', password='test-pass-123')


def test_api_closed_without_login(user):
    c = APIClient()
    r = c.get('/api/products/')
    assert r.status_code == 401 and r.json() == {'error': 'auth_required', 'message': 'Нужно войти'}
    assert 'basic' not in (r.headers.get('WWW-Authenticate') or '').lower()
    assert c.post('/api/reset/').status_code == 401
    me = c.get('/api/auth/me/')
    assert me.status_code == 401 and 'csrftoken' in me.cookies


def test_login_logout_flow(user):
    c = APIClient()
    bad = c.post('/api/auth/login/', {'username': 'jury', 'password': 'wrong'}, format='json')
    assert bad.status_code == 400 and bad.json()['error'] == 'bad_credentials'
    ok = c.post('/api/auth/login/', {'username': 'jury', 'password': 'test-pass-123'}, format='json')
    assert ok.status_code == 200 and ok.json() == {'username': 'jury'}
    assert c.get('/api/auth/me/').json() == {'username': 'jury'}
    assert c.get('/api/products/').status_code == 200
    assert c.post('/api/auth/logout/').status_code == 204
    assert c.get('/api/products/').status_code == 401


def test_csrf_required_for_writes_after_login(user):
    c = APIClient(enforce_csrf_checks=True)
    c.get('/api/auth/me/')
    token = c.cookies['csrftoken'].value
    assert c.post('/api/auth/login/', {'username': 'jury', 'password': 'test-pass-123'}, format='json',
                  HTTP_X_CSRFTOKEN=token).status_code == 200
    token = c.cookies['csrftoken'].value                     # после входа Django меняет токен
    assert c.post('/api/reset/').status_code == 403           # без X-CSRFToken изменять нельзя
    assert c.post('/api/reset/', HTTP_X_CSRFTOKEN=token).status_code == 200


def test_setlogin_creates_and_updates(db, monkeypatch):
    import io
    from django.core.management import call_command
    monkeypatch.setattr('sys.stdin', io.StringIO('first-pass-1\n'))
    call_command('setlogin', 'boss', stdout=io.StringIO())
    monkeypatch.setattr('sys.stdin', io.StringIO('second-pass-2\n'))
    call_command('setlogin', 'boss', stdout=io.StringIO())
    c = APIClient()
    assert c.post('/api/auth/login/', {'username': 'boss', 'password': 'first-pass-1'}, format='json').status_code == 400
    assert c.post('/api/auth/login/', {'username': 'boss', 'password': 'second-pass-2'}, format='json').status_code == 200
