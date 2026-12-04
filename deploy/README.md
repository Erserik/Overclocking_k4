# Выкладка «Резерв+» (itfest.overclocking.kz)

**Выложено 04.12.2026:** https://itfest.overclocking.kz, API — https://api-itfest.overclocking.kz (сервер 78.40.109.231, SSH `-p 4905 ubuntu@`). Перевыкладка текущего коммита — `deploy/deploy.sh`.

Служба на сервере называется `itfest-reserve` (`sudo systemctl status itfest-reserve`, логи — `journalctl -u itfest-reserve`).

Сервер общий (на нём другие сайты) — трогаем только `/opt/itfest-reserve`, сайт nginx `itfest` и службу `itfest-backend`.

1. Код: `rsync` каталога `backend/` (без `.venv`, баз и `experiment/lab.sqlite3`) и собранного `frontend/dist/` в `/opt/itfest-reserve/`.
2. Python: `python3 -m venv /opt/itfest-reserve/.venv && /opt/itfest-reserve/.venv/bin/pip install -r /opt/itfest-reserve/backend/requirements.txt`.
3. `/opt/itfest-reserve/backend/.env` (не в git): `RESERVE_DEBUG=0`, `RESERVE_SECRET=<случайная строка>`,
   `RESERVE_HOSTS=itfest.overclocking.kz,api-itfest.overclocking.kz,127.0.0.1`.
4. База: `manage.py migrate`, первый раз — `services.reset()` (учебный склад N1/P1/F1), эксперимент — `manage.py experiment`.
5. Служба: `deploy/itfest-backend.service` → `/etc/systemd/system/`, `systemctl enable --now itfest-backend` (порт 127.0.0.1:18090).
6. nginx: `deploy/nginx-itfest.conf` → `/etc/nginx/sites-available/itfest` + ссылка в `sites-enabled`, `nginx -t`, reload.
7. HTTPS: `certbot --nginx -d itfest.overclocking.kz -d api-itfest.overclocking.kz --redirect`.
8. Проверка: `curl https://api-itfest.overclocking.kz/api/products/` и `https://itfest.overclocking.kz/`.
