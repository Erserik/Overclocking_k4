import pytest


@pytest.fixture(scope="session")
def backend_db():
    """Тестовая база бэкенда — одна на сессию, файл во временном каталоге.

    По умолчанию бэкенд кладёт её в свой каталог (config/settings.py, TEST.NAME) — переносим.
    Файл, а не память: тесты гонки работают из нескольких потоков.
    """
    import _backend  # модуль пропускается, если бэкенда/Django нет
    from django.db import connection
    from django.test.utils import setup_test_environment, teardown_test_environment

    connection.settings_dict.setdefault("TEST", {})["NAME"] = str(_backend.TMP / "test_db.sqlite3")
    setup_test_environment()
    old_name = connection.creation.create_test_db(verbosity=0, autoclobber=True, serialize=False)
    yield
    connection.creation.destroy_test_db(old_name, verbosity=0)
    teardown_test_environment()
