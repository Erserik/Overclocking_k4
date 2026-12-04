"""Контрольные прогоны (task.pdf, стр. 16–17) через бэкенд Overclocking_k4.

Бэкенд вызывается напрямую (backend/stock/services.py), база — временный файл,
рабочая база и каталог бэкенда не затрагиваются.

Для каждого шага:
- те же ожидания, что для эталона (expect_doc / expect_derived / expect_policy);
- инварианты: свой расчёт (как в test_control.py) и services.check() бэкенда;
- дифференциальная сверка с эталоном: ok/ошибка/повтор, склад/резерв/доступно, статусы заказов.

Подготовка Django и временной базы — tests/_backend.py и фикстура backend_db (tests/conftest.py).
"""

import pytest

import _backend  # noqa: F401  (настройка Django; без бэкенда модуль пропускается)
from adapters.backend_services import BackendWarehouse
from oracle.model import Warehouse
from test_control import DATA, SCENARIOS, check_expect, check_invariants, run_step

pytestmark = pytest.mark.usefixtures("backend_db")


def test_seed_matches_document():
    """backend/data/seed.json = исходные данные стр. 15."""
    snap = BackendWarehouse().snapshot()
    assert {s: r["stock"] for s, r in snap.items()} == {s: v["stock"] for s, v in DATA["initial"].items()}
    assert all(r["reserved"] == 0 for r in snap.values())


@pytest.mark.parametrize("scenario", SCENARIOS, ids=[s["id"] for s in SCENARIOS])
def test_backend_control_scenario(scenario):
    be, ref = BackendWarehouse(), Warehouse(
        {sku: {"stock": v["stock"], "price": v["price"]} for sku, v in DATA["initial"].items()})
    be_alias, ref_alias = {}, {}
    for i, step in enumerate(scenario["steps"], 1):
        res = run_step(be, step, be_alias)
        ref_res = run_step(ref, step, ref_alias)
        where = f"{scenario['id']} шаг {i} ({step['action']}; {scenario['source']}) [бэкенд]"

        check_invariants(be, where)
        assert be.check_ok(), f"{where}: services.check() бэкенда не сошёлся"

        for group in ("expect_doc", "expect_derived", "expect_policy"):
            if group in step:
                check_expect(be, res, step[group], be_alias, f"{where} [{group}]")

        # дифференциальная сверка с эталоном
        for k in ("ok", "error", "replayed"):
            assert res.get(k) == ref_res.get(k), \
                f"{where}: {k} бэкенд={res.get(k)!r} эталон={ref_res.get(k)!r}; ответ {res.get('raw')}"
        assert be.snapshot() == ref.snapshot(), f"{where}: склад расходится с эталоном"
        assert set(be_alias) == set(ref_alias)
        for alias in be_alias:
            assert be.order(be_alias[alias])["status"] == ref.order(ref_alias[alias])["status"], \
                f"{where}: статус {alias} расходится с эталоном"
            assert be.order_journal(be_alias[alias]) == ref.order_journal(ref_alias[alias]), \
                f"{where}: журнал {alias} расходится с эталоном"
