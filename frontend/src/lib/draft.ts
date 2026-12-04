// Черновик заказа: строки, склейка одинаковых SKU, живое «доступно / не хватает», проверка ввода.
// Чистые функции — покрыты тестами (draft.test.ts).

import type { LineInput, Product } from "./types"

export type DraftRow = {
  id: string
  sku: string
  /** Текст из поля «количество» как есть. */
  qty: string
  /** Последнее верное количество этой строки: при ошибке ввода сумма и проверка наличия считаются по нему. */
  lastQty: number | null
}

export type QtyCheck = { ok: true; value: number } | { ok: false; error: string }

const MAX_DIGITS = 6

export function checkQty(text: string): QtyCheck {
  const t = text.trim()
  if (t === "") return { ok: false, error: "Укажите количество" }
  if (!/^\d+$/.test(t)) return { ok: false, error: "Только целое число больше 0" }
  if (t.replace(/^0+/, "").length > MAX_DIGITS) return { ok: false, error: "Слишком большое число" }
  const n = Number(t)
  if (n <= 0) return { ok: false, error: "Количество больше 0" }
  return { ok: true, value: n }
}

/** Новый текст количества; верное значение запоминается как «последнее верное». */
export function withQtyText(row: DraftRow, text: string): DraftRow {
  const c = checkQty(text)
  return { ...row, qty: text, lastQty: c.ok ? c.value : row.lastQty }
}

export type RowView = {
  id: string
  index: number
  sku: string
  product: Product | undefined
  /** Количество для расчётов: текущее верное или последнее верное; null — верного ещё не было. */
  qty: number | null
  error: string | null
  /** Доступно по SKU сейчас (как пришло с сервера, может быть < 0 после перепродажи). */
  available: number
  /** Сколько всего этого SKU в черновике после склейки. */
  merged: number
  /** Недостача, приходящаяся на эту строку: не больше её количества. */
  short: number
  /** Индекс первой строки с тем же SKU, если эта строка склеивается с ней. */
  duplicateOf: number | null
  sum: number
}

export type MergedLine = {
  sku: string
  name: string
  price: number
  qty: number
  available: number
  short: number
  rows: number[]
}

export type DraftAnalysis = {
  rows: RowView[]
  merged: MergedLine[]
  total: number
  units: number
  hasShortage: boolean
  /** Хотя бы одна строка посчитана по последнему верному значению. */
  usesLastValid: boolean
}

export function analyzeDraft(rows: DraftRow[], products: Product[]): DraftAnalysis {
  const bySku = new Map(products.map((p) => [p.sku, p]))
  const firstIndex = new Map<string, number>()
  const mergedMap = new Map<string, MergedLine>()

  const base = rows.map((row, index) => {
    const check = checkQty(row.qty)
    const qty = check.ok ? check.value : row.lastQty
    const product = row.sku ? bySku.get(row.sku) : undefined
    let duplicateOf: number | null = null
    if (row.sku) {
      if (firstIndex.has(row.sku)) duplicateOf = firstIndex.get(row.sku)!
      else firstIndex.set(row.sku, index)
    }
    if (row.sku && qty != null) {
      const m = mergedMap.get(row.sku) ?? {
        sku: row.sku,
        name: product?.name ?? row.sku,
        price: product?.price ?? 0,
        qty: 0,
        available: product?.available ?? 0,
        short: 0,
        rows: [],
      }
      m.qty += qty
      m.rows.push(index)
      mergedMap.set(row.sku, m)
    }
    return { row, index, qty, product, error: check.ok ? null : check.error, duplicateOf }
  })

  // Раскладываем доступное по строкам одного SKU сверху вниз: недостача строки ≤ её количества.
  const left = new Map<string, number>()
  for (const m of mergedMap.values()) {
    left.set(m.sku, Math.max(m.available, 0))
    m.short = Math.max(0, m.qty - Math.max(m.available, 0))
  }

  const views: RowView[] = base.map((b) => {
    const available = b.product?.available ?? 0
    let short = 0
    if (b.row.sku && b.qty != null) {
      const free = left.get(b.row.sku) ?? 0
      const take = Math.min(b.qty, free)
      left.set(b.row.sku, free - take)
      short = b.qty - take
    }
    return {
      id: b.row.id,
      index: b.index,
      sku: b.row.sku,
      product: b.product,
      qty: b.qty,
      error: b.error,
      available,
      merged: b.row.sku ? (mergedMap.get(b.row.sku)?.qty ?? 0) : 0,
      short,
      duplicateOf: b.duplicateOf,
      sum: (b.product?.price ?? 0) * (b.qty ?? 0),
    }
  })

  const merged = [...mergedMap.values()]
  return {
    rows: views,
    merged,
    total: views.reduce((s, r) => s + r.sum, 0),
    units: merged.reduce((s, m) => s + m.qty, 0),
    hasShortage: merged.some((m) => m.short > 0),
    usesLastValid: views.some((r) => r.error != null && r.qty != null),
  }
}

/** Ошибки ввода с теми же ключами, что у сервера: `lines`, `lines.{i}.sku`, `lines.{i}.qty`. */
export function validateDraft(rows: DraftRow[]): Record<string, string> {
  if (rows.length === 0) return { lines: "Добавьте хотя бы одну позицию" }
  const errors: Record<string, string> = {}
  rows.forEach((row, i) => {
    if (!row.sku) errors[`lines.${i}.sku`] = "Выберите товар"
    const c = checkQty(row.qty)
    if (!c.ok) errors[`lines.${i}.qty`] = c.error
  })
  return errors
}

/** Строки запроса в порядке черновика — индексы совпадают с полями ошибок сервера. */
export function linesPayload(rows: DraftRow[]): LineInput[] {
  return rows.map((row) => ({ sku: row.sku, qty: Number(row.qty.trim()) }))
}
