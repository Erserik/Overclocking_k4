"""Настройки «Резерв+». Учебный прототип: SQLite, вход по логину (сессии Django), всё локально."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ.get('RESERVE_SECRET', 'dev-only-not-a-secret')
DEBUG = os.environ.get('RESERVE_DEBUG', '1') == '1'
ALLOWED_HOSTS = os.environ.get('RESERVE_HOSTS', '*').split(',')

INSTALLED_APPS = [
    'django.contrib.contenttypes',
    'django.contrib.auth',
    'django.contrib.sessions',
    'corsheaders',
    'rest_framework',
    'stock',
]

# Вход на сайт (04.12.2026, владелец: «сделай авторизацию на сайте, чтобы другие не заходили») — сессии Django:
# cookie HttpOnly, CSRF на изменяющих запросах (DRF SessionAuthentication).
MIDDLEWARE = [
    'django.contrib.sessions.middleware.SessionMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
]

ROOT_URLCONF = 'config.urls'
WSGI_APPLICATION = 'config.wsgi.application'

# ⚠️ ЗАЩИТА ОТ ДВОЙНОЙ ПРОДАЖИ НА УРОВНЕ БАЗЫ. У SQLite обычная транзакция начинается «отложенно»: два менеджера
# могут прочитать один остаток и только потом пытаться записать. `transaction_mode=IMMEDIATE` (Django ≥ 5.1)
# занимает запись в начале каждой `transaction.atomic()` — подтверждения заказов выстраиваются в очередь, второе
# видит уже записанный резерв первого. `timeout` — сколько ждать очереди, WAL — чтение не блокирует запись.
DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': os.environ.get('RESERVE_DB', str(BASE_DIR / 'db.sqlite3')),
        'OPTIONS': {
            'transaction_mode': 'IMMEDIATE',
            'timeout': 30,
            'init_command': 'PRAGMA journal_mode=WAL;',
        },
        # Тесты гоняют два потока одновременно — нужна настоящая база-файл, а не общая память.
        'TEST': {'NAME': str(BASE_DIR / 'test_db.sqlite3')},
    }
}

# PostgreSQL (RESERVE_DB_ENGINE=postgresql): блокируются только строки товаров заказа — заказы на разные товары
# идут параллельно, ждут друг друга только заказы на один SKU (`stock/services.py`, «Блокировки»). Без переменной —
# SQLite, как выше: сайт, тесты и инструкция для жюри работают без сервера базы.
if os.environ.get('RESERVE_DB_ENGINE') == 'postgresql':
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.postgresql',
            'NAME': os.environ.get('RESERVE_PG_NAME', 'rezerv'),
            'USER': os.environ.get('RESERVE_PG_USER', ''),
            'PASSWORD': os.environ.get('RESERVE_PG_PASSWORD', ''),
            'HOST': os.environ.get('RESERVE_PG_HOST', ''),
            'PORT': os.environ.get('RESERVE_PG_PORT', ''),
        }
    }

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
LANGUAGE_CODE = 'ru'
TIME_ZONE = 'Asia/Almaty'
USE_I18N = True
USE_TZ = True

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['stock.authentication.SessionAuth'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer'],
    'EXCEPTION_HANDLER': 'stock.authentication.exception_handler',
    'DEFAULT_THROTTLE_RATES': {'login': '10/min'},
}

SECURE = os.environ.get('RESERVE_SECURE', '0') == '1'      # прод за nginx по HTTPS
SESSION_COOKIE_AGE = 7 * 24 * 3600
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = 'Lax'
SESSION_COOKIE_SECURE = SECURE
CSRF_COOKIE_SECURE = SECURE
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
CSRF_TRUSTED_ORIGINS = ['https://itfest.overclocking.kz', 'https://api-itfest.overclocking.kz',
                        'http://localhost:5180', 'http://127.0.0.1:5180', 'http://localhost:5181',
                        'http://127.0.0.1:5181']

CORS_ALLOWED_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5180',
                        'http://127.0.0.1:5180', 'https://itfest.overclocking.kz']

# Где лежат стартовый склад и результаты эксперимента.
SEED_FILE = BASE_DIR / 'data' / 'seed.json'
EXPERIMENT_DIR = BASE_DIR / 'experiment'
