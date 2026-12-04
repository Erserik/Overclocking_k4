// Проверки жюри: каждая строка таблицы контрольных прогонов из docs/CASE.md выполняется через API
// и сравнивается с ожидаемым. Перед прогоном (кроме сверки) — чистый склад: N1 5, P1 3, F1 2, резервов нет.

import * as api from "./api"
import type { ConfirmOutcome, OpOutcome } from "./api"
import { money } from "./format"
import type { LineInput, Order, Product } from "./types"
import { opId, uuid } from "./uuid"

export type Assertion = { label: string; expected: string; actual: string; ok: boolean }

export type CheckDef = {
  id: number
  title: string
  /** Строка задания, которую проверяем. */
  task: string
  /** Перед прогоном сбрасывается склад. */
  resets: boolean
  run: (c: CheckContext) => Promise<void>
}

export const SESSION = "Проверка жюри"
const SKUS = ["N1", "P1", "F1"] as const
type Sku = (typeof SKUS)[number]

const X: LineInput[] = [
  { sku: "N1", qty: 3 },
  { sku: "P1", qty: 2 },
]
const Y: LineInput[] = [
  { sku: "F1", qty: 1 },
  { sku: "P1", qty: 2 },
]
const ARENA_X: LineInput[] = [
  { sku: "N1", qty: 4 },
  { sku: "P1", qty: 1 },
]
const ARENA_Y: LineInput[] = [
  { sku: "N1", qty: 3 },
  { sku: "F1", qty: 1 },
]

type Snap = Record<string, { on: number; res: number; av: number }>

function toSnap(list: { sku: string; on_hand: number; reserved: number; available: number }[]): Snap {
  return Object.fromEntries(list.map((p) => [p.sku, { on: p.on_hand, res: p.reserved, av: p.available }]))
}

async function snap(): Promise<Snap> {
  return toSnap(await api.getProducts())
}

/** «5 · 3 · 2» — значения по SKU в порядке задания. */
function fmt(s: Snap, k: "on" | "res" | "av", skus: readonly Sku[] = SKUS) {
  return skus.map((x) => (s[x] ? String(s[x][k]) : "—")).join(" · ")
}

function sameStock(a: Snap, b: Snap) {
  return SKUS.every((k) => a[k]?.on === b[k]?.on && a[k]?.res === b[k]?.res)
}

function describe(o: ConfirmOutcome): string {
  switch (o.kind) {
    case "created":
      return `201 · ${o.order.number}`
    case "replayed":
      return `200 replayed · ${o.order.number}`
    case "deficit":
      return `409 deficit: ${o.deficits.map((d) => `${d.sku} не хватает ${d.short}`).join(", ")}`
    case "key_conflict":
      return "409 key_conflict"
    case "validation":
      return `400 validation: ${Object.keys(o.fields).join(", ")}`
    case "lost":
      return `ответа нет: ${o.message}`
    case "error":
      return `${o.status}: ${o.message}`
  }
}

function describeOp(o: OpOutcome): string {
  switch (o.kind) {
    case "done":
      return `200 · ${o.order.status_label.toLowerCase()}`
    case "replayed":
      return "200 replayed"
    case "noop":
      return "200 noop · ничего не списано"
    case "over_issue":
      return "409 over_issue"
    case "key_conflict":
      return "409 key_conflict"
    case "validation":
      return "400 validation"
    case "rejected":
      return `409 ${o.code}`
    case "lost":
      return `ответа нет: ${o.message}`
  }
}

function reservedOf(o: Order | null | undefined, skus: readonly Sku[]) {
  if (!o) return "—"
  return skus.map((s) => String(o.lines.find((l) => l.sku === s)?.reserved ?? 0)).join(" · ")
}

export class CheckContext {
  rows: Assertion[] = []
  private run = uuid().slice(0, 8)

  key(name: string) {
    return `jury-${this.run}-${name}`
  }

  expect(label: string, expected: string | number, actual: string | number, ok?: boolean) {
    const e = String(expected)
    const a = String(actual)
    this.rows.push({ label, expected: e, actual: a, ok: ok ?? e === a })
  }

  async resetStock() {
    await api.resetStock()
    const s = await snap()
    this.expect("Старт: чистый склад, на складе N1 · P1 · F1 (резервов нет)", "5 · 3 · 2", `${fmt(s, "on")}${fmt(s, "res") === "0 · 0 · 0" ? "" : `, резерв ${fmt(s, "res")}`}`)
  }

  async confirm(label: string, lines: LineInput[], key = this.key(label)): Promise<Order | null> {
    const o = await api.confirmOrder({ lines, key, session: SESSION })
    this.expect(label, "201 · в резерве", o.kind === "created" ? `201 · ${o.order.status_label.toLowerCase()}` : describe(o))
    return o.kind === "created" || o.kind === "replayed" ? o.order : null
  }

  async serverCheck() {
    const c = await api.getCheck()
    const bad = c.skus.filter((s) => !s.ok).map((s) => `${s.sku}: ${s.reserved} ≠ ${s.sum_active}`)
    this.expect("Сверка /api/check/: резерв = сумма активных заказов, остатки ≥ 0", "ok", c.ok ? "ok" : `расхождение ${bad.join(", ")}`)
  }
}

export const CHECKS: CheckDef[] = [
  {
    id: 1,
    title: "Заказ X: 3 × N1 и 2 × P1",
    task: "Сумма 5 200 тг. После подтверждения доступно 2 × N1 и 1 × P1. Физический остаток прежний",
    resets: true,
    async run(c) {
      await c.resetStock()
      const x = await c.confirm("Подтверждение X", X)
      c.expect("Сумма заказа X", money(5200), x ? money(x.total) : "—")
      const s = await snap()
      c.expect("Доступно N1 · P1", "2 · 1", fmt(s, "av", ["N1", "P1"]))
      c.expect("На складе N1 · P1 · F1 — физический остаток прежний", "5 · 3 · 2", fmt(s, "on"))
      await c.serverCheck()
    },
  },
  {
    id: 2,
    title: "Заказ Y: 1 × F1 и 2 × P1 при активном X",
    task: "Не хватает 1 × P1. У F1 по-прежнему доступны обе единицы",
    resets: true,
    async run(c) {
      await c.resetStock()
      await c.confirm("Подтверждение X", X)
      const y = await api.confirmOrder({ lines: Y, key: c.key("y"), session: SESSION })
      c.expect("Ответ на Y", "409 deficit", y.kind === "deficit" ? "409 deficit" : describe(y))
      const p1 = y.kind === "deficit" ? y.deficits.find((d) => d.sku === "P1") : undefined
      c.expect("P1: нужно · доступно · не хватает", "2 · 1 · 1", p1 ? `${p1.requested} · ${p1.available} · ${p1.short}` : "—")
      c.expect("В дефиците только P1", "P1", y.kind === "deficit" ? y.deficits.map((d) => d.sku).join(", ") : "—")
      const s = await snap()
      c.expect("F1 доступно — обе единицы", "2", s.F1 ? String(s.F1.av) : "—")
      c.expect("Резерв N1 · P1 · F1 — только X, отказ Y ничего не оставил", "3 · 2 · 0", fmt(s, "res"))
      await c.serverCheck()
    },
  },
  {
    id: 3,
    title: "Отмените X, подтвердите Y, выдайте Y дважды",
    task: "После отмены X — исходные количества. После выдачи Y на складе N1=5, P1=1, F1=1. Резервы нулевые, второе нажатие ничего не списывает",
    resets: true,
    async run(c) {
      await c.resetStock()
      const x = await c.confirm("Подтверждение X", X)
      if (!x) return
      const cancel = await api.cancelOrder(x.id, { op_id: opId("C"), session: SESSION })
      c.expect("Отмена X", "200 · отменён", describeOp(cancel))
      let s = await snap()
      c.expect("После отмены X доступно N1 · P1 · F1 — исходные", "5 · 3 · 2", fmt(s, "av"))
      const y = await c.confirm("Подтверждение Y", Y)
      if (!y) return
      const first = await api.issueOrder(y.id, { op_id: opId("E"), session: SESSION })
      c.expect("Выдача Y — первое нажатие", "200 · выдан", describeOp(first))
      // Второе нажатие — новый запрос (как у второго клиента): сервер должен ответить «нечего выдавать»
      const second = await api.issueOrder(y.id, { op_id: opId("E"), session: SESSION })
      c.expect("Выдача Y — второе нажатие", "200 noop · ничего не списано", describeOp(second))
      s = await snap()
      c.expect("На складе N1 · P1 · F1", "5 · 1 · 1", fmt(s, "on"))
      c.expect("Резервы N1 · P1 · F1", "0 · 0 · 0", fmt(s, "res"))
      await c.serverCheck()
    },
  },
  {
    id: 4,
    title: "С чистого склада X; выдача E1 = 1 × N1 + 1 × P1, повтор E1, отмена остатка",
    task: "После E1 на складе N1=4, P1=2, в резерве X — N1=2, P1=1. Повтор E1 — те же значения. После отмены резерв 0, доступно 4 × N1, 2 × P1, 2 × F1. История объясняет каждое изменение",
    resets: true,
    async run(c) {
      await c.resetStock()
      const x = await c.confirm("Подтверждение X", X)
      if (!x) return
      const e1Lines: LineInput[] = [
        { sku: "N1", qty: 1 },
        { sku: "P1", qty: 1 },
      ]
      const e1 = await api.issueOrder(x.id, { op_id: "E1", lines: e1Lines, session: SESSION })
      c.expect("Выдача E1", "200 · частично выдан", describeOp(e1))
      let s = await snap()
      c.expect("После E1 на складе N1 · P1", "4 · 2", fmt(s, "on", ["N1", "P1"]))
      c.expect("После E1 в резерве X: N1 · P1", "2 · 1", reservedOf(e1.kind === "done" ? e1.order : null, ["N1", "P1"]))
      const again = await api.issueOrder(x.id, { op_id: "E1", lines: e1Lines, session: SESSION })
      c.expect("Повтор E1", "200 replayed", describeOp(again))
      s = await snap()
      c.expect("После повтора на складе N1 · P1 — те же", "4 · 2", fmt(s, "on", ["N1", "P1"]))
      c.expect("После повтора в резерве X: N1 · P1 — те же", "2 · 1", reservedOf(await api.getOrder(x.id), ["N1", "P1"]))
      const cancel = await api.cancelOrder(x.id, { op_id: opId("C"), session: SESSION })
      c.expect("Отмена остатка", "200 · отменён", describeOp(cancel))
      s = await snap()
      c.expect("Резерв N1 · P1 · F1", "0 · 0 · 0", fmt(s, "res"))
      c.expect("Доступно N1 · P1 · F1", "4 · 2 · 2", fmt(s, "av"))
      const journal = await api.getJournal({ order: x.id })
      const count = (op: string) => journal.filter((e) => e.op === op).length
      c.expect(
        "История X в журнале: строк резерва · выдачи · отмены (повтор E1 не записан)",
        "2 · 2 · 2",
        `${count("reserve")} · ${count("issue")} · ${count("cancel")}`,
      )
      await c.serverCheck()
    },
  },
  {
    id: 5,
    title: "Два менеджера и последний товар (режим C): X = 4 × N1 + 1 × P1, Y = 3 × N1 + 1 × F1",
    task: "Оба порядка — успешен ровно один заказ. X первым → доступно N1=1, P1=2, F1=2. Y первым → N1=2, P1=3, F1=1. Физические остатки прежние, отклонённый заказ не оставляет резерва",
    resets: true,
    async run(c) {
      const cases = [
        { order: "xy" as const, label: "X раньше Y", winner: "X", avail: "1 · 2 · 2" },
        { order: "yx" as const, label: "Y раньше X", winner: "Y", avail: "2 · 3 · 1" },
      ]
      for (const k of cases) {
        const r = await api.arenaRace({ mode: "C", order: k.order, x: { lines: ARENA_X }, y: { lines: ARENA_Y }, reset: true })
        const s = toSnap(r.products)
        c.expect(`${k.label}: прошёл`, k.winner, r.results.filter((x) => x.ok).map((x) => x.session).join(", ") || "никто")
        c.expect(`${k.label}: доступно N1 · P1 · F1`, k.avail, fmt(s, "av"))
        c.expect(`${k.label}: на складе — прежний`, "5 · 3 · 2", fmt(s, "on"))
        c.expect(`${k.label}: двойная продажа`, "нет", r.oversold.length ? r.oversold.map((o) => `${o.sku} −${o.short}`).join(", ") : "нет")
      }
      const t = await api.arenaRace({ mode: "C", order: "together", x: { lines: ARENA_X }, y: { lines: ARENA_Y }, reset: true })
      const winners = t.results.filter((x) => x.ok).map((x) => x.session)
      c.expect("Общий сигнал: прошёл ровно один", "1", String(winners.length))
      const expectAvail = winners[0] === "X" ? "1 · 2 · 2" : "2 · 3 · 1"
      c.expect(`Общий сигнал: доступно (победил ${winners[0] ?? "—"})`, expectAvail, fmt(toSnap(t.products), "av"))
      c.expect("Общий сигнал: двойная продажа", "нет", t.oversold.length ? t.oversold.map((o) => `${o.sku} −${o.short}`).join(", ") : "нет")
      await c.serverCheck()
    },
  },
  {
    id: 6,
    title: "Потерянное подтверждение и конфликт ключа",
    task: "Повтор с тем же ключом → прежний ID, склад не меняется. Тот же ключ с другим составом — конфликт",
    resets: true,
    async run(c) {
      await c.resetStock()
      const key = c.key("lost")
      const first = await c.confirm("Подтверждение X с ключом K", X, key)
      const before = await snap()
      const again = await api.confirmOrder({ lines: X, key, session: SESSION })
      const sameId = again.kind === "replayed" && first != null && again.order.id === first.id
      c.expect(
        "Ответ потерян — повтор с тем же K",
        `200 replayed · ID ${first?.id ?? "—"}`,
        again.kind === "replayed" ? `200 replayed · ID ${again.order.id}` : describe(again),
        sameId,
      )
      const after = await snap()
      c.expect("Склад после повтора", "без изменений", sameStock(before, after) ? "без изменений" : `изменился: резерв ${fmt(after, "res")}`)
      const other: LineInput[] = [
        { sku: "N1", qty: 2 },
        { sku: "P1", qty: 2 },
      ]
      const conflict = await api.confirmOrder({ lines: other, key, session: SESSION })
      c.expect("Тот же K, другой состав (2 × N1 + 2 × P1)", "409 key_conflict", describe(conflict))
      const orders = await api.getOrders()
      c.expect("Заказов создано", "1", String(orders.length))
      c.expect("Склад после конфликта", "без изменений", sameStock(before, await snap()) ? "без изменений" : "изменился")
      await c.serverCheck()
    },
  },
  {
    id: 7,
    title: "Сверка: резерв каждого SKU = сумма активных резервов по заказам",
    task: "Проверяется текущий склад, без сброса: сервер (/api/check/) и независимый пересчёт на экране по списку заказов",
    resets: false,
    async run(c) {
      await c.serverCheck()
      const [orders, products] = await Promise.all([api.getOrders(), api.getProducts()])
      const active = orders.filter((o) => o.status === "reserved" || o.status === "partially_issued")
      const sum = (sku: string) => active.reduce((n, o) => n + (o.lines.find((l) => l.sku === sku)?.reserved ?? 0), 0)
      const s = toSnap(products)
      c.expect("Резерв N1 · P1 · F1 на складе = сумма по активным заказам", fmt(s, "res"), SKUS.map((k) => String(sum(k))).join(" · "))
      c.expect(
        "Остатки и доступное не ниже нуля",
        "да",
        products.every((p: Product) => p.on_hand >= 0 && p.available >= 0) ? "да" : "нет",
      )
    },
  },
]

export type StepState = {
  status: "idle" | "running" | "passed" | "failed" | "error"
  rows: Assertion[]
  error?: string
  ms?: number
  at?: string
}

export async function runCheck(def: CheckDef): Promise<StepState> {
  const c = new CheckContext()
  const t0 = performance.now()
  try {
    await def.run(c)
    const ms = Math.round(performance.now() - t0)
    const ok = c.rows.length > 0 && c.rows.every((r) => r.ok)
    return { status: ok ? "passed" : "failed", rows: c.rows, ms, at: new Date().toISOString() }
  } catch (e) {
    return {
      status: "error",
      rows: c.rows,
      error: e instanceof Error ? e.message : String(e),
      ms: Math.round(performance.now() - t0),
      at: new Date().toISOString(),
    }
  }
}
