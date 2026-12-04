"""Гонка двух сеансов на бэкенде (task.pdf, стр. 17, «Контрольная гонка», «Потерянное подтверждение»).

Свои потоки с общим сигналом старта вызывают backend/stock/services.py напрямую (не modes.run_pair).
Допустимые итоги считаются эталоном oracle.model: X первым или Y первым.

R1 — X против Y, общий старт;
R2 — то же, окно гонки расширено паузой в момент чтения остатка (через probe бэкенда);
R3 — один и тот же запрос с одним ключом из двух потоков одновременно;
R4 — контроль детектора: наивный режим B бэкенда обязан дать нарушение.

Повторов конечное число: проход не доказывает отсутствие гонки, опора — R4.
"""

import threading
import time

import pytest

import _backend  # noqa: F401  (настройка Django; без бэкенда модуль пропускается)
from django.db import connections
from stock import modes, services
from stock.models import Order

from oracle.model import Warehouse
from test_control import DATA

pytestmark = pytest.mark.usefixtures("backend_db")

REPEATS = 30
READ_PAUSE_S = 0.02
X = [{"sku": "N1", "qty": 4}, {"sku": "P1", "qty": 1}]
Y = [{"sku": "N1", "qty": 3}, {"sku": "F1", "qty": 1}]
INITIAL_STOCK = {sku: v["stock"] for sku, v in DATA["initial"].items()}


# ---------- инструменты ----------

class SlowReadProbe:
    """probe для services.confirm: пауза при каждом чтении остатка (расширяет окно гонки)."""

    def ev(self, event, **kw):
        if event == "read":
            time.sleep(READ_PAUSE_S)


def run_together(*fns):
    """Запустить функции в отдельных потоках по общему сигналу. Исключения возвращаются как результат."""
    barrier = threading.Barrier(len(fns))
    results = [None] * len(fns)

    def worker(i, fn):
        try:
            barrier.wait(timeout=5)
            results[i] = fn()
        except BaseException as e:  # noqa: BLE001 — любое исключение в потоке = нарушение
            results[i] = ("exception", repr(e))
        finally:
            connections.close_all()

    threads = [threading.Thread(target=worker, args=(i, fn)) for i, fn in enumerate(fns)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=30)
    assert not any(t.is_alive() for t in threads), "поток завис"
    return results


def backend_outcome():
    """Итог бэкенда: (на складе, в резерве) по SKU и составы заказов."""
    stock = tuple(sorted((p["sku"], p["on_hand"], p["reserved"]) for p in services.products_payload()))
    orders = tuple(sorted(tuple(sorted((l.product_id, l.ordered) for l in o.lines.all()))
                          for o in Order.objects.all()))
    return stock, orders


def oracle_outcome(*sequence):
    wh = Warehouse({sku: {"stock": v["stock"], "price": v["price"]} for sku, v in DATA["initial"].items()})
    for key, lines in sequence:
        wh.confirm(key, lines)
    stock = tuple(sorted((s, r["stock"], r["reserved"]) for s, r in wh.snapshot().items()))
    orders = tuple(sorted(tuple(sorted((s, ln["ordered"]) for s, ln in o["lines"].items()))
                          for o in (wh.order(oid) for oid in wh._orders)))
    return stock, orders


ACCEPTABLE_XY = {oracle_outcome(("kx", X), ("ky", Y)), oracle_outcome(("ky", Y), ("kx", X))}


def race_violations(results, acceptable):
    """Нарушения после гонки двух подтверждений. Пустой список — всё верно."""
    v = []
    for r in results:
        if isinstance(r, tuple) and r and r[0] == "exception":
            v.append(f"исключение в потоке: {r[1]}")
    codes = [r[0] for r in results if isinstance(r, tuple) and isinstance(r[0], int)]
    if codes.count(201) != 1:
        v.append(f"успешных подтверждений {codes.count(201)}, нужно ровно 1 (коды {codes})")
    for r in results:
        if isinstance(r, tuple) and r[0] == 409 and r[1].get("error") != "deficit":
            v.append(f"отказ не по дефициту: {r[1]}")
    outcome = backend_outcome()
    if outcome not in acceptable:
        v.append(f"итог {outcome} не входит в допустимые {sorted(acceptable)}")
    on_hand = {s: on for s, on, _ in outcome[0]}
    if on_hand != INITIAL_STOCK:
        v.append(f"физический остаток изменился: {on_hand}")
    oversold = modes.oversold()
    if oversold:
        v.append(f"двойная продажа: {oversold}")
    if not services.check()["ok"]:
        v.append(f"резерв ≠ сумма активных резервов: {services.check()}")
    return v


# ---------- R1, R2 ----------

@pytest.mark.parametrize("slow_read", [False, True], ids=["R1-common-start", "R2-slow-read"])
def test_race_exactly_one_wins(slow_read):
    """стр. 17: «Успешен ровно один заказ… Отклонённый заказ не оставляет резерва»."""
    wins = {"X": 0, "Y": 0}
    for n in range(REPEATS):
        services.reset()
        probe_x = SlowReadProbe() if slow_read else None
        probe_y = SlowReadProbe() if slow_read else None
        results = run_together(lambda: services.confirm(X, "kx", "Менеджер 1", probe=probe_x),
                               lambda: services.confirm(Y, "ky", "Менеджер 2", probe=probe_y))
        violations = race_violations(results, ACCEPTABLE_XY)
        assert not violations, f"прогон {n + 1}/{REPEATS}: {violations}"
        wins["X" if results[0][0] == 201 else "Y"] += 1
    print(f"\nпобеды за {REPEATS} прогонов: {wins}")


# ---------- R3 ----------

def test_same_key_concurrent_creates_one_order():
    """стр. 17: повтор с тем же ключом → прежний ID заказа, склад не меняется — и при наложении во времени."""
    acceptable = {oracle_outcome(("K1", X))}
    for n in range(REPEATS):
        services.reset()
        results = run_together(lambda: services.confirm(X, "K1", "Менеджер 1", probe=SlowReadProbe()),
                               lambda: services.confirm(X, "K1", "Менеджер 1", probe=SlowReadProbe()))
        where = f"прогон {n + 1}/{REPEATS}"
        assert all(isinstance(r[0], int) for r in results), f"{where}: {results}"
        codes = sorted(r[0] for r in results)
        assert codes == [200, 201], f"{where}: коды {codes}, ответы {results}"
        ids = {r[1]["id"] for r in results}
        assert len(ids) == 1, f"{where}: разные ID заказа {ids}"
        assert [bool(r[1].get("replayed")) for r in sorted(results, key=lambda r: r[0])] == [True, False]
        assert Order.objects.count() == 1, f"{where}: заказов {Order.objects.count()}"
        assert backend_outcome() in acceptable, f"{where}: итог {backend_outcome()}"
        assert services.check()["ok"] and not modes.oversold()


# ---------- R4 ----------

def test_detector_catches_naive_mode_b():
    """Контроль: наивный режим B (чтение и запись раздельно) при общем чтении обязан нарушить правила.

    Если детектор здесь ничего не нашёл — проверки R1–R3 ничего не доказывают.
    """
    services.reset()
    log, lock, t0 = [], threading.Lock(), time.perf_counter()
    reads = threading.Barrier(2)
    px = modes.Probe("X", log, t0, lock, read_barrier=reads)
    py = modes.Probe("Y", log, t0, lock, read_barrier=reads)
    results = run_together(lambda: modes.naive_confirm("B", X, "kx", "Менеджер 1", px),
                           lambda: modes.naive_confirm("B", Y, "ky", "Менеджер 2", py))
    violations = race_violations(results, ACCEPTABLE_XY)
    assert any("двойная продажа" in v for v in violations), f"детектор не сработал: {violations}"
    assert any("ровно 1" in v for v in violations), violations
