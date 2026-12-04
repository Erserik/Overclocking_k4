"""Подготовка Django-бэкенда Overclocking_k4 для наших тестов (без pytest-django).

Импорт этого модуля из тестового модуля: если бэкенда или Django нет — модуль пропускается.
Базы (основная и тестовая) — во временном каталоге; каталог бэкенда не затрагивается.
Сама тестовая база создаётся фикстурой backend_db (tests/conftest.py).
"""

import os
import sys
import tempfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
# Внутри репозитория команды (verification/ рядом с backend/) или рядом с клоном Overclocking_k4.
_CANDIDATES = [ROOT.parent / "backend", ROOT.parent / "Overclocking_k4" / "backend"]
BACKEND_DIR = Path(os.environ.get("BACKEND_DIR")
                   or next((p for p in _CANDIDATES if (p / "manage.py").is_file()), _CANDIDATES[0]))

if not (BACKEND_DIR / "manage.py").is_file():
    pytest.skip(f"бэкенд не найден: {BACKEND_DIR} (задайте BACKEND_DIR)", allow_module_level=True)
for _mod in ("django", "rest_framework", "corsheaders"):
    pytest.importorskip(_mod)

TMP = Path(tempfile.mkdtemp(prefix="reserve-backend-"))
os.environ["RESERVE_DB"] = str(TMP / "db.sqlite3")          # основная база — не рабочая
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
for _p in (str(BACKEND_DIR), str(ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

import django  # noqa: E402

django.setup()
