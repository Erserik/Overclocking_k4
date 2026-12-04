import { describe, expect, it } from "vitest"

import { analyzeDraft, checkQty, linesPayload, validateDraft, withQtyText, type DraftRow } from "./draft"
import type { Product } from "./types"

const stock = (n1: number, p1: number, f1: number, reserved: Partial<Record<string, number>> = {}): Product[] => [
  { sku: "N1", name: "Блокнот", price: 1200, on_hand: n1, reserved: reserved.N1 ?? 0, available: n1 - (reserved.N1 ?? 0) },
  { sku: "P1", name: "Набор ручек", price: 800, on_hand: p1, reserved: reserved.P1 ?? 0, available: p1 - (reserved.P1 ?? 0) },
  { sku: "F1", name: "Папка", price: 600, on_hand: f1, reserved: reserved.F1 ?? 0, available: f1 - (reserved.F1 ?? 0) },
]

let seq = 0
const row = (sku: string, qty: string, lastQty: number | null = null): DraftRow => {
  const check = checkQty(qty)
  return { id: `r${++seq}`, sku, qty, lastQty: check.ok ? check.value : lastQty }
}

describe("checkQty — количество: положительное целое", () => {
  it.each([
    ["3", 3],
    [" 2 ", 2],
    ["007", 7],
  ])("принимает %j", (text, value) => {
    expect(checkQty(text)).toEqual({ ok: true, value })
  })

  it.each(["", "0", "-1", "1.5", "abc", "1e3", "+2", "1234567"])("отклоняет %j и говорит, что исправить", (text) => {
    const r = checkQty(text)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.length).toBeGreaterThan(0)
  })
})

describe("analyzeDraft — склейка одинаковых SKU и живое «доступно / не хватает»", () => {
  it("заказ X жюри: 3×N1 + 2×P1 = 5 200 тг, всего хватает", () => {
    const a = analyzeDraft([row("N1", "3"), row("P1", "2")], stock(5, 3, 2))
    expect(a.total).toBe(5200)
    expect(a.hasShortage).toBe(false)
    expect(a.merged.map((m) => [m.sku, m.qty])).toEqual([["N1", 3], ["P1", 2]])
  })

  it("одинаковые SKU складываются до проверки наличия (N1 2 + 1 = 3)", () => {
    const a = analyzeDraft([row("N1", "2"), row("N1", "1"), row("P1", "2")], stock(5, 3, 2))
    expect(a.merged.map((m) => [m.sku, m.qty])).toEqual([["N1", 3], ["P1", 2]])
    expect(a.rows[1].duplicateOf).toBe(0)
    expect(a.rows[0].merged).toBe(3)
    expect(a.total).toBe(5200)
  })

  it("заказ Y жюри при активном X: не хватает 1×P1, у F1 хватает", () => {
    const a = analyzeDraft([row("F1", "1"), row("P1", "2")], stock(5, 3, 2, { N1: 3, P1: 2 }))
    expect(a.rows.map((r) => r.short)).toEqual([0, 1])
    expect(a.merged.find((m) => m.sku === "P1")).toMatchObject({ qty: 2, available: 1, short: 1 })
    expect(a.hasShortage).toBe(true)
  })

  it("недостача по склеенному SKU раскладывается по строкам и не больше потребности строки", () => {
    const a = analyzeDraft([row("N1", "3"), row("N1", "3")], stock(5, 3, 2))
    expect(a.rows.map((r) => r.short)).toEqual([0, 1])
    expect(a.merged[0]).toMatchObject({ qty: 6, available: 5, short: 1 })
  })

  it("при перепроданном остатке (доступно < 0) «не хватает» = потребность строки, не больше", () => {
    const a = analyzeDraft([row("N1", "1")], stock(5, 3, 2, { N1: 7 }))
    expect(a.rows[0].short).toBe(1)
    expect(a.merged[0].short).toBe(1)
  })

  it("при ошибке ввода берёт последнее верное количество: сумма не пропадает", () => {
    const good = row("N1", "2")
    const broken = withQtyText(good, "2.5")
    expect(broken.lastQty).toBe(2)
    const a = analyzeDraft([broken, row("P1", "1")], stock(5, 3, 2))
    expect(a.rows[0].error).toBeTruthy()
    expect(a.rows[0].qty).toBe(2)
    expect(a.total).toBe(2 * 1200 + 800)
    expect(a.usesLastValid).toBe(true)
  })
})

describe("validateDraft — ключи полей как у сервера", () => {
  it("пустой черновик", () => {
    expect(validateDraft([])).toEqual({ lines: "Добавьте хотя бы одну позицию" })
  })

  it("помечает именно ту строку и поле", () => {
    const errors = validateDraft([row("N1", "2"), row("P1", "0"), row("", "1")])
    expect(Object.keys(errors).sort()).toEqual(["lines.1.qty", "lines.2.sku"])
  })

  it("верный черновик уходит строками в том же порядке (индексы совпадают с полями сервера)", () => {
    const rows = [row("N1", "2"), row("N1", " 1 "), row("P1", "2")]
    expect(validateDraft(rows)).toEqual({})
    expect(linesPayload(rows)).toEqual([
      { sku: "N1", qty: 2 },
      { sku: "N1", qty: 1 },
      { sku: "P1", qty: 2 },
    ])
  })
})
