# API «Резерв+» — контракт бэкенда и фронтенда

Бэкенд: Django + DRF, `http://127.0.0.1:8010/api/`. Фронтенд в dev-режиме проксирует `/api` на этот адрес.
Все числа — целые (штуки), деньги — целые тенге. Ошибки — JSON с полем `error`.

## Вход (сессии Django)

Все `/api/*`, кроме трёх ниже, — только после входа. Без сессии — **401** `{"error": "auth_required",
"message": "Нужно войти"}`, заголовок `WWW-Authenticate: Session` (не `Basic` — браузер не покажет своё окно).

| Запрос | Ответ |
|---|---|
| `GET /api/auth/me/` | вошёл — 200 `{"username"}`; нет — 401 `auth_required`; всегда ставит cookie `csrftoken` |
| `POST /api/auth/login/` `{"username", "password"}` | 200 `{"username"}` + cookie сессии (HttpOnly, SameSite=Lax, 7 дней; на проде Secure); неверно — 400 `bad_credentials`; больше 10 попыток в минуту с адреса — 429 `throttled` |
| `POST /api/auth/logout/` | 204 |

- Изменяющие запросы после входа — с заголовком `X-CSRFToken` = cookie `csrftoken`, иначе 403 `{"error": "csrf"}`.
  После входа Django меняет `csrftoken` — читать cookie на каждом запросе, не кэшировать.
- Доверенные адреса для CSRF: `https://itfest.overclocking.kz`, `https://api-itfest.overclocking.kz`, dev —
  `http://localhost:5180/5181` и `127.0.0.1` (прокси Vite с `changeOrigin` работает как есть).
- Логин заводит владелец на сервере: `python manage.py setlogin <логин>` (пароль спросит дважды; в git его нет).

## Товар (SKU)

```json
{"sku": "N1", "name": "Блокнот", "price": 1200, "on_hand": 5, "reserved": 0, "available": 5}
```

`available = on_hand − reserved`. Новый заказ подтверждается только из `available`.

| Метод | Адрес | Что делает |
|---|---|---|
| GET | `/api/products/` | Список SKU с остатками |
| POST | `/api/reset/` | Чистый склад из текущих исходных данных (`/api/seed/`; без правок — `backend/data/seed.json`): заказы и журнал удаляются |
| GET | `/api/seed/` | Исходные данные: `{rows: [{sku, name, price, on_hand}], custom, original}` — `original` = таблица кейса |
| PUT | `/api/seed/` | `{rows: [...]}` — жюри меняет количество и цену, добавляет свои товары; склад начинается заново. SKU — латиница, цифры, «-», до 20; цена и количество — целые ≥ 0; N1, P1, F1 удалять нельзя. 400 `validation` с `fields` (`rows.1.sku`…) — ничего не меняется |
| DELETE | `/api/seed/` | Вернуть таблицу кейса и начать с чистого склада |
| GET | `/api/check/` | Сверка: резерв каждого SKU = сумма резервов активных заказов, остатки ≥ 0 |

`GET /api/check/` → `{"ok": true, "skus": [{"sku": "N1", "reserved": 3, "sum_active": 3, "ok": true}]}`

## Заказ

```json
{
  "id": 1, "number": "З-0001", "status": "reserved", "status_label": "В резерве",
  "total": 5200, "key": "9b1c…", "session": "Менеджер 1", "created_at": "2026-12-04T12:00:00+05:00",
  "lines": [
    {"sku": "N1", "name": "Блокнот", "price": 1200, "ordered": 3, "issued": 0, "reserved": 3, "sum": 3600}
  ]
}
```

Статусы: `reserved` «В резерве», `partially_issued` «Частично выдан», `issued` «Выдан», `cancelled` «Отменён».
Резерв строки = заказано − выдано, у отменённого и выданного — 0.

| Метод | Адрес | Что делает |
|---|---|---|
| GET | `/api/orders/` | Заказы, новые сверху |
| GET | `/api/orders/{id}/` | Один заказ |
| POST | `/api/orders/` | Подтвердить заказ (создать и зарезервировать) |
| POST | `/api/orders/{id}/cancel/` | Отменить: освободить невыданный резерв |
| POST | `/api/orders/{id}/issue/` | Выдать всё или часть |

### POST `/api/orders/` — подтверждение

```json
{"lines": [{"sku": "N1", "qty": 2}, {"sku": "N1", "qty": 1}, {"sku": "P1", "qty": 2}],
 "key": "uuid-черновика", "session": "Менеджер 1"}
```

- Одинаковые SKU складываются до проверки наличия (здесь N1 = 3).
- `key` — ключ запроса. Фронт создаёт его один раз на черновик и шлёт тот же при повторе.
- Всё или ничего: резерв ставится только если хватает ВСЕХ строк.

| Ответ | Когда |
|---|---|
| `201` заказ | Подтверждён, статус `reserved` |
| `200` заказ + `"replayed": true` | Тот же `key` и тот же состав уже подтверждены — прежний заказ, склад не менялся |
| `409` `{"error": "deficit", "deficits": [{"sku": "P1", "name": "Набор ручек", "requested": 2, "available": 1, "short": 1}]}` | Не хватает хотя бы одной позиции. Ничего не зарезервировано |
| `409` `{"error": "key_conflict", "order_id": 1, "message": "…"}` | Тот же `key`, но другой состав |
| `400` `{"error": "validation", "fields": {"lines.0.qty": "Целое число больше 0"}}` | Ошибка ввода — какое поле исправить |

### POST `/api/orders/{id}/issue/` — выдача

```json
{"op_id": "E1", "lines": [{"sku": "N1", "qty": 1}, {"sku": "P1", "qty": 1}]}
```

- Без `lines` — выдать весь оставшийся резерв.
- `op_id` — ключ операции: повтор с тем же `op_id` и составом → `200` + `"replayed": true`, склад не меняется;
  тот же `op_id` с другим составом → `409 key_conflict`.
- Больше остатка по заказу хотя бы в одной строке → `409 {"error": "over_issue", "lines": [{"sku", "requested", "remaining"}]}`,
  операция отклоняется целиком.
- Выдача: `on_hand −= qty`, `reserved −= qty`, `issued += qty`.

### POST `/api/orders/{id}/cancel/`

`{"op_id": "необязательно"}`. Освобождает только невыданное. Повтор отмены ничего не меняет (`"replayed": true`).

## Журнал операций

GET `/api/journal/?sku=N1&order=1` → новые сверху:

```json
{"id": 7, "at": "…", "order_id": 1, "order_number": "З-0001", "op": "issue", "op_label": "Выдача",
 "op_key": "E1", "session": "Менеджер 1", "sku": "N1",
 "d_on_hand": -1, "d_reserved": -1, "on_hand_after": 4, "reserved_after": 2, "available_after": 2, "note": ""}
```

`GET /api/journal/?after=<id>` — только события новее `id`, по порядку (для уведомлений: опрашивать раз в 2–3 с,
показывать события других сеансов, `session` ≠ свой).

Операции: `reserve` «Резерв», `issue` «Выдача», `cancel` «Отмена», `reject` «Отказ: дефицит» (изменения 0, пишется,
чтобы было видно попытку), `reset` «Чистый склад».

## Арена: два менеджера одновременно (испытание и эксперимент)

POST `/api/arena/race/`

```json
{"mode": "C", "order": "together",
 "x": {"lines": [{"sku": "N1", "qty": 4}, {"sku": "P1", "qty": 1}]},
 "y": {"lines": [{"sku": "N1", "qty": 3}, {"sku": "F1", "qty": 1}]},
 "reset": true}
```

- `mode`: `A` — проверка только по физическому остатку; `B` — проверка доступного, запись отдельно и с паузой
  (оба «сеанса» видят один остаток); `C` — весь заказ одной транзакцией с ключом повтора (так работает приложение).
- `order`: `xy` — X раньше Y, `yx` — Y раньше X, `together` — общий сигнал старта.

Ответ:

```json
{"mode": "C", "order": "together",
 "results": [{"session": "X", "ok": true, "order_id": 1, "error": null},
             {"session": "Y", "ok": false, "order_id": null, "error": "deficit"}],
 "products": [{"sku": "N1", "on_hand": 5, "reserved": 4, "available": 1}],
 "oversold": [{"sku": "N1", "short": 2}],
 "log": [{"t_ms": 0, "session": "X", "event": "read", "sku": "N1", "value": 5}]}
```

`oversold` — SKU, где резерв больше остатка (двойная продажа). В C пусто всегда.

POST `/api/arena/replay/` `{"key": "…"}` — «потерянный ответ»: повтор подтверждения с тем же ключом → прежний ID.

## Эксперимент

GET `/api/experiment/` — последняя таблица прогонов A/B/C (12 на режим): сценарий, порядок, режим, ожидаемый и
фактический итог, корректно ли, максимальный дефицит, повторные списания, время. Пересчёт —
`python manage.py experiment`.
