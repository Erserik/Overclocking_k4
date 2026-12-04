"""Контрольные прогоны (task.pdf, стр. 16–17) через эталонную модель.

После каждого шага проверяются инварианты:
- резерв по SKU = сумма активных резервов по заказам (стр. 17);
- на складе, в резерве и доступно — не меньше 0;
- журнал объясняет состояние: начальный склад + сумма изменений = текущее.
"""

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from oracle.model import Warehouse  # noqa: E402

DATA = json.loads((ROOT / "scenarios" / "control.json").read_text(encoding="utf-8"))
SCENARIOS = DATA["scenarios"]


def make_warehouse() -> Warehouse:
    return Warehouse({sku: {"stock": v["stock"], "price": v["price"]}
                      for sku, v in DATA["initial"].items()})


def run_step(wh: Warehouse, step: dict, aliases: dict) -> dict:
    action = step["action"]
    if action == "confirm":
        res = wh.confirm(step["request_key"], step["lines"])
        if res.get("ok") and "alias" in step:
            aliases[step["alias"]] = res["order_id"]
        return res
    if action == "issue":
        return wh.issue(aliases[step["order"]], step["operation_id"], step.get("lines"))
    if action == "cancel":
        return wh.cancel(aliases[step["order"]], step.get("operation_id"))
    raise ValueError(f"неизвестное действие: {action}")


def check_invariants(wh: Warehouse, where: str) -> None:
    snap = wh.snapshot()
    by_orders = wh.reserved_by_orders()
    for sku, row in snap.items():
        assert row["reserved"] == by_orders[sku], \
            f"{where}: резерв {sku}={row['reserved']} ≠ сумма по заказам {by_orders[sku]}"
        for k in ("stock", "reserved", "available"):
            assert row[k] >= 0, f"{where}: {k} {sku} < 0"

    replay = {sku: {"stock": v["stock"], "reserved": 0} for sku, v in DATA["initial"].items()}
    for entry in wh.journal:
        for ch in entry["changes"]:
            replay[ch["sku"]]["stock"] += ch["stock"]
            replay[ch["sku"]]["reserved"] += ch["reserved"]
    for sku, row in snap.items():
        assert (row["stock"], row["reserved"]) == \
            (replay[sku]["stock"], replay[sku]["reserved"]), \
            f"{where}: журнал не объясняет состояние {sku}"


def check_expect(wh: Warehouse, res: dict, exp: dict, aliases: dict, where: str) -> None:
    snap = wh.snapshot()
    for key, value in exp.items():
        if key in ("stock", "reserved", "available"):
            actual = {sku: snap[sku][key] for sku in value}
            assert actual == value, f"{where}: {key} {actual} ≠ {value}"
        elif key == "shortages":
            actual = [{"sku": s["sku"], "deficit": s["deficit"]} for s in res.get("shortages", [])]
            assert actual == value, f"{where}: дефицит {actual} ≠ {value}"
        elif key == "order_remaining":
            for alias, rem in value.items():
                actual = {s: q for s, q in wh.order_remaining(aliases[alias]).items() if s in rem}
                assert actual == rem, f"{where}: остаток {alias} {actual} ≠ {rem}"
        elif key == "order_status":
            for alias, st in value.items():
                actual = wh.order(aliases[alias])["status"]
                assert actual == st, f"{where}: статус {alias} {actual} ≠ {st}"
        elif key == "same_order_as":
            assert res.get("order_id") == aliases[value], \
                f"{where}: ID {res.get('order_id')} ≠ ID {value} {aliases[value]}"
        elif key == "order_journal":
            for alias, rows in value.items():
                actual = [list(r) for r in wh.order_journal(aliases[alias])]
                assert actual == rows, f"{where}: журнал {alias} {actual} ≠ {rows}"
        else:
            assert res.get(key) == value, f"{where}: {key}={res.get(key)!r} ≠ {value!r}; ответ {res}"


@pytest.mark.parametrize("scenario", SCENARIOS, ids=[s["id"] for s in SCENARIOS])
def test_control_scenario(scenario):
    wh = make_warehouse()
    aliases: dict = {}
    for i, step in enumerate(scenario["steps"], 1):
        res = run_step(wh, step, aliases)
        where = f"{scenario['id']} шаг {i} ({step['action']}; {scenario['source']})"
        check_invariants(wh, where)
        for group in ("expect_doc", "expect_derived", "expect_policy"):
            if group in step:
                check_expect(wh, res, step[group], aliases, f"{where} [{group}]")


# ---- поведение модели, не покрытое контрольными прогонами ----

def test_same_sku_merged_before_check():
    """стр. 15: «Объединяйте одинаковые SKU до проверки наличия»."""
    wh = make_warehouse()
    res = wh.confirm("k", [{"sku": "F1", "qty": 1}, {"sku": "F1", "qty": 2}])
    assert res["ok"] is False and res["shortages"] == [
        {"sku": "F1", "requested": 3, "available": 2, "deficit": 1}]
    assert wh.snapshot()["F1"]["reserved"] == 0
    # тот же ключ: объединённый состав равен 2 × F1 одной строкой
    assert wh.confirm("k2", [{"sku": "F1", "qty": 1}, {"sku": "F1", "qty": 1}])["ok"]
    assert wh.confirm("k2", [{"sku": "F1", "qty": 2}])["replayed"] is True


def test_partial_issue_rejected_whole():
    """стр. 16: превышение по одной строке отклоняет всю операцию."""
    wh = make_warehouse()
    oid = wh.confirm("k", [{"sku": "N1", "qty": 3}, {"sku": "P1", "qty": 2}])["order_id"]
    before = wh.snapshot()
    res = wh.issue(oid, "E1", [{"sku": "N1", "qty": 1}, {"sku": "P1", "qty": 3}])
    assert res["ok"] is False and res["error"] == "exceeds_remaining"
    assert wh.snapshot() == before
    # отклонённая операция не запоминается под ID
    assert wh.issue(oid, "E1", [{"sku": "N1", "qty": 1}])["ok"] is True


def test_issue_same_id_other_lines_conflict():
    wh = make_warehouse()
    oid = wh.confirm("k", [{"sku": "N1", "qty": 3}])["order_id"]
    assert wh.issue(oid, "E1", [{"sku": "N1", "qty": 1}])["ok"]
    before = wh.snapshot()
    res = wh.issue(oid, "E1", [{"sku": "N1", "qty": 2}])
    assert res["error"] == "conflict" and wh.snapshot() == before


@pytest.mark.parametrize("qty", [0, -1, 1.5, "abc", "0", "²", True, None])
def test_quantity_validation(qty):
    """стр. 15: количество — положительное целое; при ошибке указать поле."""
    wh = make_warehouse()
    res = wh.confirm("k", [{"sku": "N1", "qty": qty}])
    assert res["error"] == "validation" and res["field"] == "lines[0].qty"
    assert [e["operation"] for e in wh.journal] == ["reset"]   # ошибка ввода не пишется


def test_digit_string_and_lowercase_sku_accepted():
    """Как в бэкенде: «3» строкой допустимо, SKU без учёта регистра."""
    wh = make_warehouse()
    res = wh.confirm("k", [{"sku": "N1", "qty": 2}, {"sku": "n1", "qty": "1"}])
    assert res["ok"] and wh.order(res["order_id"])["lines"] == {"N1": {"ordered": 3, "issued": 0}}


def test_operation_id_scoped_to_order():
    """Как в бэкенде: ключ операции действует в пределах заказа."""
    wh = make_warehouse()
    a = wh.confirm("ka", [{"sku": "N1", "qty": 1}])["order_id"]
    b = wh.confirm("kb", [{"sku": "P1", "qty": 1}])["order_id"]
    assert wh.issue(a, "E1")["replayed"] is False
    res = wh.issue(b, "E1")
    assert res["ok"] and res["replayed"] is False and wh.order(b)["status"] == "issued"


def test_issue_nothing_left_is_noop():
    """Выдача без строк по выданному заказу и без ключа — успех без изменений."""
    wh = make_warehouse()
    oid = wh.confirm("k", [{"sku": "F1", "qty": 1}])["order_id"]
    wh.issue(oid)
    before, journal_len = wh.snapshot(), len(wh.journal)
    res = wh.issue(oid)
    assert res["ok"] and res["noop"] and wh.snapshot() == before and len(wh.journal) == journal_len
    assert wh.issue(oid, None, [{"sku": "F1", "qty": 1}])["error"] == "exceeds_remaining"


def test_reject_logged_with_zero_changes():
    """Как в бэкенде: отказ по дефициту попадает в журнал без заказа и с нулевыми изменениями."""
    wh = make_warehouse()
    wh.confirm("k", [{"sku": "N1", "qty": 9}, {"sku": "P1", "qty": 1}])
    last = wh.journal[-1]
    assert last["operation"] == "reject" and last["order_id"] is None
    assert [(c["sku"], c["stock"], c["reserved"]) for c in last["changes"]] == [("N1", 0, 0), ("P1", 0, 0)]
