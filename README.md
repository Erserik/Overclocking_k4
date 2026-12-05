# Резерв+ — рабочее место менеджера: резерв товара под заказы

Co-Pilot 2026, студенческая лига, кейс BusinessTech «Резервирование товара для заказов» (`docs/CASE.md`).

- `backend/` — Django + DRF; SQLite по умолчанию, на сайте — PostgreSQL: заказы, резерв, отмена, частичная выдача, журнал, защита от двойной продажи и
  повторов, стенд эксперимента A/B/C.
- `frontend/` — React + Vite + Tailwind: склад, заказ, журнал, «Арена двух менеджеров».
- `docs/` — кейс, контракт API (`docs/API.md`), журнал ИИ.

## Запуск бэкенда

```bash
python3 -m venv .venv && .venv/bin/pip install -r backend/requirements.txt
cd backend
../.venv/bin/python manage.py migrate
../.venv/bin/python manage.py shell -c "from stock import services; services.reset()"   # учебный склад N1/P1/F1
../.venv/bin/python manage.py setlogin demo   # логин для входа на сайт: пароль спросит дважды
../.venv/bin/python manage.py runserver 127.0.0.1:8010
```

- Вход на сайт обязателен: без сессии API отвечает 401 (`docs/API.md`, «Вход»). Логин и пароль для жюри — в заявке.
  Сменить пароль — та же команда `setlogin <логин>`.

- Тесты (контрольные прогоны жюри, гонка двух сеансов, эксперимент): `cd backend && ../.venv/bin/python -m pytest`
- Независимая проверка (эталон по тексту задания, прогоны стр. 16–17 через бэкенд, гонка): `cd verification && ../.venv/bin/python -m pytest`
- PostgreSQL вместо SQLite (блокировка по товару, а не на всю базу): `RESERVE_DB_ENGINE=postgresql RESERVE_PG_NAME=<база>`
  (+ `RESERVE_PG_USER`, `RESERVE_PG_PASSWORD`, `RESERVE_PG_HOST`, `RESERVE_PG_PORT`); с этими переменными `pytest` гоняет
  весь набор на PostgreSQL, включая 6 тестов `tests/test_postgres.py`.
- Эксперимент A/B/C (12 прогонов на режим, отдельная база): `../.venv/bin/python manage.py experiment` →
  `backend/experiment/results.md`, `results.csv`, `results.json`.
- Стартовый склад — таблица кейса в `backend/data/seed.json`. Жюри меняет количества и цены и добавляет свои товары
  на «Складе» («Исходные данные») или `PUT /api/seed/`; «Вернуть исходные» — `DELETE /api/seed/`.

