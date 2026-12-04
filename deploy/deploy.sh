#!/usr/bin/env bash
# Перевыкладка «Резерв+» на https://itfest.overclocking.kz из ТЕКУЩЕГО КОММИТА (незакоммиченное не уезжает).
# База (backend/db.sqlite3) и секреты (backend/.env) на сервере не трогаются.
set -euo pipefail
ROOT=$(git rev-parse --show-toplevel)
TMP=$(mktemp -d)
HOST=ubuntu@78.40.109.231
git -C "$ROOT" worktree add -q --detach "$TMP/src" HEAD
trap 'git -C "$ROOT" worktree remove --force "$TMP/src" 2>/dev/null; rm -rf "$TMP"' EXIT
(cd "$TMP/src/frontend" && npm ci --no-audit --no-fund >/dev/null && npm run build >/dev/null)
git -C "$TMP/src" archive HEAD backend deploy > "$TMP/backend.tar"
tar -C "$TMP/src/frontend" -czf "$TMP/dist.tgz" dist
scp -P 4905 "$TMP/backend.tar" "$TMP/dist.tgz" "$HOST:/opt/itfest-reserve/"
ssh -p 4905 "$HOST" 'set -e; cd /opt/itfest-reserve && tar -xf backend.tar && rm -rf frontend/dist \
  && tar -C frontend -xzf dist.tgz && rm backend.tar dist.tgz && cd backend && set -a && . ./.env && set +a \
  && ../.venv/bin/pip install -q -r requirements.txt && ../.venv/bin/python manage.py migrate -v 0 \
  && sudo systemctl restart itfest-reserve && sleep 2 && systemctl is-active itfest-reserve'
curl -s -o /dev/null -w "itfest %{http_code}\n" https://itfest.overclocking.kz/
curl -s -o /dev/null -w "api %{http_code}\n" https://api-itfest.overclocking.kz/api/products/
echo "Выложен коммит $(git -C "$ROOT" rev-parse --short HEAD)"
