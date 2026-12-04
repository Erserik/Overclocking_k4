"""Вход на сайт «Резерв+» (04.12.2026): сессии Django, все `/api/*` — только после входа.

Владелец: «сделай авторизацию на сайте, чтобы другие не заходили». Экран входа — во фронте; здесь проверка на сервере:
без неё `curl -X POST /api/reset/` оставался бы открытым. Пароли в git не храним — учётку заводят на сервере
командой `manage.py createsuperuser` (см. README).
"""
from django.contrib.auth import authenticate, login, logout
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView


@method_decorator(ensure_csrf_cookie, name='dispatch')
class MeView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        if request.user.is_authenticated:
            return Response({'username': request.user.get_username()})
        return Response({'error': 'auth_required', 'message': 'Нужно войти'}, status=status.HTTP_401_UNAUTHORIZED)


@method_decorator(ensure_csrf_cookie, name='dispatch')
class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def post(self, request):
        data = request.data or {}
        user = authenticate(request, username=str(data.get('username') or '').strip(),
                            password=str(data.get('password') or ''))
        if user is None or not user.is_active:
            return Response({'error': 'bad_credentials', 'message': 'Неверный логин или пароль'},
                            status=status.HTTP_400_BAD_REQUEST)
        login(request, user)
        return Response({'username': user.get_username()})


class LogoutView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)
