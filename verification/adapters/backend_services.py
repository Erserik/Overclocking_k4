"""Адаптер бэкенда Overclocking_k4 к интерфейсу эталона oracle.model.Warehouse.

Вызывает backend/stock/services.py напрямую (без HTTP и входа) и переводит ответы
в вид эталона, чтобы одни и те же проверки работали для обоих.
Django должен быть настроен до импорта (см. tests/test_backend_control.py).
"""

from __future__ import annotations

from typing import Any

from stock import services          # noqa: E402  (бэкенд)
from stock.models import Order      # noqa: E402

_ERRORS = {
    "deficit": "insufficient",
    "key_conflict": "conflict",
    "over_issue": "exceeds_remaining",
    "cancelled": "invalid_state",
    "already_issued": "invalid_state",
    "not_found": "not_found",
    "validation": "validation",
}


def _fail(code: int, body: dict) -> dict:
    res = {"ok": False, "error": _ERRORS.get(body.get("error"), f"unexpected:{body.get('error')}"),
           "raw": (code, body)}
    if body.get("error") == "deficit":
        res["shortages"] = [{"sku": d["sku"], "requested": d["requested"],
                             "available": d["available"], "deficit": d["short"]}
                            for d in body["deficits"]]
    if "order_id" in body:
        res["order_id"] = body["order_id"]
    if body.get("error") == "over_issue":
        res["lines"] = body["lines"]
    return res


def _order_ok(code: int, body: dict) -> dict:
    return {"ok": True, "order_id": body["id"], "status": body["status"], "total": body["total"],
            "replayed": bool(body.get("replayed")), "noop": bool(body.get("noop")), "raw": (code, body)}


class BackendWarehouse:
    """Склад бэкенда с интерфейсом Warehouse. Конструктор делает «Чистый склад»."""

    def __init__(self) -> None:
        services.reset()

    # ---------- операции ----------

    def confirm(self, request_key: str | None, lines: list[dict]) -> dict:
        code, body = services.confirm(lines, request_key)
        return _order_ok(code, body) if code in (200, 201) else _fail(code, body)

    def issue(self, order_id: int, operation_id: str | None = None,
              lines: list[dict] | None = None) -> dict:
        code, body = services.issue(order_id, operation_id, lines)
        return _order_ok(code, body) if code == 200 else _fail(code, body)

    def cancel(self, order_id: int, operation_id: str | None = None) -> dict:
        code, body = services.cancel(order_id, operation_id)
        return _order_ok(code, body) if code == 200 else _fail(code, body)

    # ---------- чтение состояния ----------

    def snapshot(self) -> dict[str, dict[str, int]]:
        return {p["sku"]: {"stock": p["on_hand"], "reserved": p["reserved"], "available": p["available"]}
                for p in services.products_payload()}

    def order(self, order_id: int) -> dict[str, Any] | None:
        o = Order.objects.filter(pk=order_id).first()
        if o is None:
            return None
        return {"id": o.id, "status": o.status,
                "lines": {l.product_id: {"ordered": l.ordered, "issued": l.issued} for l in o.lines.all()}}

    def order_remaining(self, order_id: int) -> dict[str, int]:
        o = Order.objects.get(pk=order_id)
        return {l.product_id: l.reserved for l in o.lines.all()}

    def reserved_by_orders(self) -> dict[str, int]:
        total = {sku: 0 for sku in self.snapshot()}
        for row in services.check()["skus"]:
            total[row["sku"]] = row["sum_active"]
        return total

    def check_ok(self) -> bool:
        """Собственная сверка бэкенда (services.check)."""
        return services.check()["ok"]

    @property
    def journal(self) -> list[dict]:
        """Журнал по возрастанию id; одна запись на строку Movement."""
        rows = sorted(services.journal(limit=100000), key=lambda m: m["id"])
        return [{"seq": m["id"], "order_id": m["order_id"], "operation": m["op"],
                 "changes": [{"sku": m["sku"], "stock": m["d_on_hand"], "reserved": m["d_reserved"]}]}
                for m in rows]

    def order_journal(self, order_id: int) -> list[tuple[str, str, int, int]]:
        return [(e["operation"], ch["sku"], ch["stock"], ch["reserved"])
                for e in self.journal if e["order_id"] == order_id for ch in e["changes"]]
