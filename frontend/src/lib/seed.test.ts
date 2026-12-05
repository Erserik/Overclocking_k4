import { describe, expect, it } from "vitest"

import { emptyRow, hasErrors, serverErrors, toDraft, toPayload, validateDraft, type SeedRow } from "./seed"

const ORIGINAL: SeedRow[] = [
  { sku: "N1", name: "Блокнот", price: 1200, on_hand: 5 },
  { sku: "P1", name: "Набор ручек", price: 800, on_hand: 3 },
  { sku: "F1", name: "Папка", price: 600, on_hand: 2 },
]
const LOCKED = ORIGINAL.map((r) => r.sku)
let n = 0
const id = () => `r${++n}`

describe("seed editor", () => {
  it("исходный набор проходит проверку, строки N1/P1/F1 закреплены", () => {
    const draft = toDraft(ORIGINAL, LOCKED, id)
    expect(draft.every((r) => r.locked)).toBe(true)
    expect(hasErrors(validateDraft(draft, LOCKED))).toBe(false)
  })

  it("свой товар: SKU приводится к верхнему регистру, числа уходят числами", () => {
    const draft = [...toDraft(ORIGINAL, LOCKED, id), { ...emptyRow(id), sku: " st-1 ", name: " Степлер ", price: "450", on_hand: "7" }]
    expect(hasErrors(validateDraft(draft, LOCKED))).toBe(false)
    expect(toPayload(draft).at(-1)).toEqual({ sku: "ST-1", name: "Степлер", price: 450, on_hand: 7 })
  })

  it("ошибки у полей: кириллица в SKU, повтор SKU, пустое название, «²» и минус в числах", () => {
    const draft = [
      ...toDraft(ORIGINAL, LOCKED, id),
      { ...emptyRow(id), sku: "Ш1", name: "x", price: "1", on_hand: "1" },
      { ...emptyRow(id), sku: "n1", name: "", price: "-5", on_hand: "²" },
    ]
    const e = validateDraft(draft, LOCKED)
    expect(e.cells["3.sku"]).toMatch(/Латиница/)
    expect(e.cells["4.sku"]).toMatch(/уже есть/)
    expect(e.cells["4.name"]).toBeTruthy()
    expect(e.cells["4.price"]).toBeTruthy()
    expect(e.cells["4.on_hand"]).toBeTruthy()
  })

  it("исходные товары удалять нельзя, строк не больше 50", () => {
    const withoutF1 = toDraft(ORIGINAL.slice(0, 2), LOCKED, id)
    expect(validateDraft(withoutF1, LOCKED).rows).toMatch(/F1/)
    const many = [...toDraft(ORIGINAL, LOCKED, id), ...Array.from({ length: 48 }, (_, i) => ({ ...emptyRow(id), sku: `X${i}`, name: "x" }))]
    expect(validateDraft(many, LOCKED).rows).toMatch(/50/)
  })

  it("ошибки сервера раскладываются по полям", () => {
    const e = serverErrors({ "rows.1.sku": "Повтор SKU", "rows.0.on_hand": ["Целое ≥ 0"], rows: "N1 удалять нельзя" })
    expect(e.cells).toEqual({ "1.sku": "Повтор SKU", "0.on_hand": "Целое ≥ 0" })
    expect(e.rows).toBe("N1 удалять нельзя")
  })
})
