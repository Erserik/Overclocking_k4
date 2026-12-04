# Выкладка «Резерв+» (itfest.overclocking.kz)

Сервер общий (на нём другие сайты) — трогаем только `/srv/itfest`, сайт nginx `itfest` и службу `itfest-backend`.

1. Код: `rsync` каталога `backend/` (без `.venv`, баз и `experiment/lab.sqlite3`) и собранного `frontend/dist/` в `/srv/itfest/`.
2. Python: `python3 -m venv /srv/itfest/.venv && /srv/itfest/.venv/bin/pip install -r /srv/itfest/backend/requirements.txt`.
3. `/srv/itfest/backend/.env` (не в git): `RESERVE_DEBUG=0`, `RESERVE_SECRET=<случайная строка>`,
   `RESERVE_HOSTS=itfest.overclocking.kz,api-itfest.overclocking.kz,127.0.0.1`.
4. База: `manage.py migrate`, первый раз — `services.reset()` (учебный склад N1/P1/F1), эксперимент — `manage.py experiment`.
5. Служба: `deploy/itfest-backend.service` → `/etc/systemd/system/`, `systemctl enable --now itfest-backend` (порт 127.0.0.1:8090).
6. nginx: `deploy/nginx-itfest.conf` → `/etc/nginx/sites-available/itfest` + ссылка в `sites-enabled`, `nginx -t`, reload.
7. HTTPS: `certbot --nginx -d itfest.overclocking.kz -d api-itfest.overclocking.kz --redirect`.
8. Проверка: `curl https://api-itfest.overclocking.kz/api/products/` и `https://itfest.overclocking.kz/`.
