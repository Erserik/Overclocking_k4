"""Проверка входа для DRF (04.12.2026). Отдельно от `auth.py` с вьюхами: DRF читает классы из настроек при импорте
`rest_framework.views` — модуль с вьюхами здесь дал бы кольцевой импорт."""
from rest_framework import exceptions, status
from rest_framework.authentication import SessionAuthentication


class SessionAuth(SessionAuthentication):
    """Сессии DRF, но с ответом 401 (а не 403) — и БЕЗ `WWW-Authenticate: Basic`: иначе браузер покажет своё окно."""

    def authenticate_header(self, request):
        return 'Session'


def exception_handler(exc, context):
    from rest_framework.views import exception_handler as drf_handler
    response = drf_handler(exc, context)
    if response is None:
        return None
    if isinstance(exc, (exceptions.NotAuthenticated, exceptions.AuthenticationFailed)):
        response.status_code = status.HTTP_401_UNAUTHORIZED
        response.data = {'error': 'auth_required', 'message': 'Нужно войти'}
    elif isinstance(exc, exceptions.Throttled):
        response.data = {'error': 'throttled', 'message': 'Слишком много попыток входа — подождите минуту'}
    elif isinstance(exc, exceptions.PermissionDenied) and 'CSRF' in str(exc.detail):
        response.data = {'error': 'csrf', 'message': 'Обновите страницу и повторите (CSRF)'}
    return response
