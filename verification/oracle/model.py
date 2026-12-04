"""Эталонная последовательная модель склада с резервированием.

Источник требований: task.pdf (экспорт task.docx), стр. 15–17, кейс BusinessTech
«Резервирование товара для заказов».

Модель без БД и без конкурентности: каждая операция атомарна по построению.
Интерфейс — простые dict/list, не зависит от API бэкенда.

Где документ молчит, поведение согласовано с бэкендом
(Overclocking_k4: backend/stock/services.py, models.py):
- количество — положительное целое; строка из цифр («3») допустима; SKU
  приводится к верхнему регистру;
- одинаковые SKU объединяются, порядок строк — порядок первого появления;
- request_key подтверждения: тот же состав → прежний результат, другой → конфликт;
  отклонённое подтверждение под ключом не запоминается; пустой ключ — без защиты;
- operation_id выдачи действует в пределах заказа: (order_id, "issue", operation_id);
  тот же ID и состав → прежний результат, другой состав → конфликт;
- выдача без строк (lines=None) = выдать весь остаток; если остаток 0 — успех noop;
- выдача по выданному заказу не запрещена: строки дают «больше остатка», без строк — noop;
- отмена: повтор по статусу (уже отменён → успех без изменений), operation_id только в журнал;
- при нехватке — все дефицитные SKU в порядке строк заказа;
- журнал: reset (исходный склад), reserve, issue, cancel и reject (отказ по дефициту,
  изменения 0, без заказа); повторы, конфликты и ошибки ввода не пишутся.
"""

from __future__ import annotations

import copy
from typing import Any

# Статусы заказа. RESERVED соответствует «В резерве» (стр. 15).
RESERVED = "reserved"
PARTIALLY_ISSUED = "partially_issued"
ISSUED = "issued"
CANCELLED = "cancelled"

ACTIVE_STATUSES = (RESERVED, PARTIALLY_ISSUED)


def _err(code: str, **details: Any) -> dict:
    return {"ok": False, "error": code, **details}


def _as_qty(value: Any) -> int | None:
    """Положительное целое; строка из цифр допустима. bool — нет."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, str) and value.strip().isdigit():
        try:
            n = int(value.strip())
        except ValueError:  # «²»: isdigit() истинно, int() падает
            return None
        return n if n > 0 else None
    return None


def _validate_lines(lines: Any, catalog: dict) -> tuple[dict[str, int] | None, dict | None]:
    """Проверяет строки и объединяет одинаковые SKU (стр. 15: «до проверки наличия»).

    Возвращает (merged, None) или (None, error). merged сохраняет порядок первого появления.
    """
    if not isinstance(lines, list) or not lines:
        return None, _err("validation", field="lines", message="нужен непустой список строк")
    merged: dict[str, int] = {}
    for i, line in enumerate(lines):
        if not isinstance(line, dict):
            return None, _err("validation", field=f"lines[{i}]", message="строка должна быть объектом")
        sku = str(line.get("sku") or "").strip().upper()
        if sku not in catalog:
            return None, _err("validation", field=f"lines[{i}].sku", message=f"неизвестный SKU: {sku!r}")
        qty = _as_qty(line.get("qty"))
        if qty is None:
            return None, _err("validation", field=f"lines[{i}].qty",
                              message="количество должно быть положительным целым")
        merged[sku] = merged.get(sku, 0) + qty
    return merged, None


class Warehouse:
    def __init__(self, catalog: dict[str, dict]):
        """catalog: {sku: {"stock": int, "price": int}}. Резервы на старте нулевые."""
        self._catalog = {sku: {"price": v["price"]} for sku, v in catalog.items()}
        self._stock = {sku: v["stock"] for sku, v in catalog.items()}
        self._reserved = {sku: 0 for sku in catalog}
        self._orders: dict[str, dict] = {}
        self._confirm_keys: dict[str, dict] = {}            # request_key -> {"lines", "order_id"}
        self._operations: dict[tuple, dict] = {}            # (order_id, kind, op_id) -> {"lines"}
        self._next_order = 1
        self.journal: list[dict] = []
        self._log(None, "reset", {}, [{"sku": s, "stock": 0, "reserved": 0} for s in self._stock])

    # ---------- чтение состояния ----------

    def snapshot(self) -> dict[str, dict[str, int]]:
        return {
            sku: {
                "stock": self._stock[sku],
                "reserved": self._reserved[sku],
                "available": self._stock[sku] - self._reserved[sku],
            }
            for sku in self._stock
        }

    def order(self, order_id: str) -> dict | None:
        o = self._orders.get(order_id)
        return copy.deepcopy(o) if o else None

    def order_remaining(self, order_id: str) -> dict[str, int]:
        """Активный резерв заказа по SKU (заказано − выдано; 0, если заказ не активен)."""
        o = self._orders[order_id]
        if o["status"] not in ACTIVE_STATUSES:
            return {sku: 0 for sku in o["lines"]}
        return {sku: ln["ordered"] - ln["issued"] for sku, ln in o["lines"].items()}

    def reserved_by_orders(self) -> dict[str, int]:
        """Сумма активных резервов по заказам, по SKU (для инварианта стр. 17)."""
        total = {sku: 0 for sku in self._stock}
        for oid in self._orders:
            for sku, q in self.order_remaining(oid).items():
                total[sku] += q
        return total

    def order_journal(self, order_id: str) -> list[tuple[str, str, int, int]]:
        """Движения заказа: (операция, SKU, изменение склада, изменение резерва)."""
        return [(e["operation"], ch["sku"], ch["stock"], ch["reserved"])
                for e in self.journal if e["order_id"] == order_id for ch in e["changes"]]

    def quote(self, lines: list[dict]) -> dict:
        """Сумма заказа без резервирования (стр. 15, «Создание заказа»)."""
        merged, err = _validate_lines(lines, self._catalog)
        if err:
            return err
        return {"ok": True, "lines": merged, "total": self._total(merged)}

    # ---------- операции ----------

    def confirm(self, request_key: str | None, lines: list[dict]) -> dict:
        """Подтверждение заказа: все строки резервируются атомарно (стр. 15, 17)."""
        merged, err = _validate_lines(lines, self._catalog)
        if err:
            return err
        key = str(request_key).strip() if request_key else ""

        if key and key in self._confirm_keys:
            prev = self._confirm_keys[key]
            if prev["lines"] == merged:   # dict ==: порядок строк не важен
                return self._order_result(prev["order_id"], replayed=True)
            return _err("conflict", request_key=key, order_id=prev["order_id"],
                        message="тот же ключ запроса с другим составом заказа")

        shortages = []
        for sku, qty in merged.items():
            available = self._stock[sku] - self._reserved[sku]
            if qty > available:
                shortages.append({"sku": sku, "requested": qty,
                                  "available": available, "deficit": qty - max(available, 0)})
        if shortages:
            self._log(None, "reject", {"request_key": key},
                      [{"sku": s, "stock": 0, "reserved": 0} for s in merged])
            return _err("insufficient", shortages=shortages, total=self._total(merged))

        order_id = f"ORD-{self._next_order}"
        self._next_order += 1
        for sku, qty in merged.items():
            self._reserved[sku] += qty
        self._orders[order_id] = {
            "id": order_id,
            "status": RESERVED,
            "lines": {sku: {"ordered": q, "issued": 0} for sku, q in merged.items()},
            "total": self._total(merged),
        }
        self._log(order_id, "reserve", {"request_key": key},
                  [{"sku": s, "stock": 0, "reserved": +q} for s, q in merged.items()])
        if key:
            self._confirm_keys[key] = {"lines": dict(merged), "order_id": order_id}
        return self._order_result(order_id, replayed=False)

    def issue(self, order_id: str, operation_id: str | None = None,
              lines: list[dict] | None = None) -> dict:
        """Выдача (полная при lines=None или частичная).

        Отклоняется целиком, если хоть одна строка больше остатка по заказу (стр. 16).
        """
        merged = None
        if lines is not None:
            merged, err = _validate_lines(lines, self._catalog)
            if err:
                return err
        op = str(operation_id).strip() if operation_id else ""

        o = self._orders.get(order_id)
        if o is None:
            return _err("not_found", order_id=order_id)

        if op and (order_id, "issue", op) in self._operations:
            if self._operations[(order_id, "issue", op)]["lines"] == merged:
                return self._order_result(order_id, replayed=True)
            return _err("conflict", operation_id=op, order_id=order_id,
                        message="тот же ID операции с другим составом")

        if o["status"] == CANCELLED:
            return _err("invalid_state", order_id=order_id, status=CANCELLED)

        remaining = self.order_remaining(order_id)
        if merged is None:
            to_issue = {s: q for s, q in remaining.items() if q > 0}
        else:
            to_issue = merged
        if not to_issue:
            return self._order_result(order_id, replayed=False, noop=True)

        exceeded = [
            {"sku": s, "requested": q, "remaining": remaining.get(s, 0)}
            for s, q in to_issue.items() if q > remaining.get(s, 0)
        ]
        if exceeded:
            return _err("exceeds_remaining", order_id=order_id, lines=exceeded)

        for sku, qty in to_issue.items():
            self._stock[sku] -= qty
            self._reserved[sku] -= qty
            o["lines"][sku]["issued"] += qty
        o["status"] = ISSUED if all(q == 0 for q in self.order_remaining(order_id).values()) \
            else PARTIALLY_ISSUED
        self._log(order_id, "issue", {"operation_id": op},
                  [{"sku": s, "stock": -q, "reserved": -q} for s, q in to_issue.items()])
        if op:
            self._operations[(order_id, "issue", op)] = {"lines": None if merged is None else dict(merged)}
        return self._order_result(order_id, replayed=False, issued=dict(to_issue))

    def cancel(self, order_id: str, operation_id: str | None = None) -> dict:
        """Отмена: освобождает только невыданную часть (стр. 16). Повтор определяется по статусу."""
        o = self._orders.get(order_id)
        if o is None:
            return _err("not_found", order_id=order_id)
        if o["status"] == CANCELLED:
            return self._order_result(order_id, replayed=True)
        if o["status"] == ISSUED:
            return _err("invalid_state", order_id=order_id, status=ISSUED)

        released = {s: q for s, q in self.order_remaining(order_id).items() if q > 0}
        for sku, qty in released.items():
            self._reserved[sku] -= qty
        o["status"] = CANCELLED
        self._log(order_id, "cancel", {"operation_id": str(operation_id or "")},
                  [{"sku": s, "stock": 0, "reserved": -q} for s, q in released.items()])
        return self._order_result(order_id, replayed=False, released=released)

    # ---------- служебное ----------

    def _order_result(self, order_id: str, replayed: bool, **extra: Any) -> dict:
        o = self._orders[order_id]
        return {"ok": True, "order_id": order_id, "status": o["status"], "total": o["total"],
                "replayed": replayed, **extra}

    def _total(self, merged: dict[str, int]) -> int:
        return sum(self._catalog[s]["price"] * q for s, q in merged.items())

    def _log(self, order_id: str | None, operation: str, ids: dict, changes: list[dict]) -> None:
        self.journal.append({
            "seq": len(self.journal) + 1,
            "order_id": order_id,
            "operation": operation,
            **ids,
            "changes": changes,
        })
