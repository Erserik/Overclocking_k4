// Редактор исходных данных склада: черновик строк, проверка по тем же правилам, что на сервере
// (GET/PUT/DELETE /api/seed/), и разбор ошибок сервера по полям. Решает сервер — проверка здесь только
// подсказывает сразу, не дожидаясь ответа.

export type SeedRow = { sku: string; name: string; price: number; on_hand: number }
export type SeedField = "sku" | "name" | "price" | "on_hand"
export type DraftRow = { id: string; sku: string; name: string; price: string; on_hand: string; locked: boolean }
/** Ошибки: cells — по ключу `${номер строки}.${поле}`, rows — общая ошибка набора. */
export type SeedErrors = { rows?: string; cells: Record<string, string> }

export const MAX_ROWS = 50
const SKU_RE = /^[A-Z0-9-]{1,20}$/
const INT_RE = /^\d+$/

export const cellKey = (i: number, f: SeedField) => `${i}.${f}`

export function toDraft(rows: SeedRow[], lockedSkus: string[], newId: () => string): DraftRow[] {
  return rows.map((r) => ({
    id: newId(),
    sku: r.sku,
    name: r.name,
    price: String(r.price),
    on_hand: String(r.on_hand),
    locked: lockedSkus.includes(r.sku),
  }))
}

export function emptyRow(newId: () => string): DraftRow {
  return { id: newId(), sku: "", name: "", price: "0", on_hand: "1", locked: false }
}

export function validateDraft(rows: DraftRow[], lockedSkus: string[]): SeedErrors {
  const cells: Record<string, string> = {}
  const seen = new Map<string, number>()
  rows.forEach((r, i) => {
    const sku = r.sku.trim().toUpperCase()
    if (!sku) cells[cellKey(i, "sku")] = "Укажите SKU"
    else if (!SKU_RE.test(sku)) cells[cellKey(i, "sku")] = "Латиница, цифры и «-», до 20 символов"
    else if (seen.has(sku)) cells[cellKey(i, "sku")] = `Такой SKU уже есть в строке ${(seen.get(sku) ?? 0) + 1}`
    else seen.set(sku, i)
    const name = r.name.trim()
    if (name.length < 1 || name.length > 120) cells[cellKey(i, "name")] = "Название — от 1 до 120 символов"
    if (!INT_RE.test(r.price.trim())) cells[cellKey(i, "price")] = "Целое число от 0"
    if (!INT_RE.test(r.on_hand.trim())) cells[cellKey(i, "on_hand")] = "Целое число от 0"
  })
  let rowsError: string | undefined
  const missing = lockedSkus.filter((s) => !seen.has(s) && !rows.some((r) => r.sku.trim().toUpperCase() === s))
  if (rows.length < 1 || rows.length > MAX_ROWS) rowsError = `Товаров должно быть от 1 до ${MAX_ROWS}`
  else if (missing.length) rowsError = `Исходные товары ${missing.join(", ")} удалять нельзя`
  return { rows: rowsError, cells }
}

export const hasErrors = (e: SeedErrors) => Boolean(e.rows) || Object.keys(e.cells).length > 0

export function toPayload(rows: DraftRow[]) {
  return rows.map((r) => ({
    sku: r.sku.trim().toUpperCase(),
    name: r.name.trim(),
    price: INT_RE.test(r.price.trim()) ? Number(r.price.trim()) : r.price,
    on_hand: INT_RE.test(r.on_hand.trim()) ? Number(r.on_hand.trim()) : r.on_hand,
  }))
}

/** Ответ 400 сервера: {"fields": {"rows.1.sku": "…", "rows": "…"}} → ошибки у полей. */
export function serverErrors(fields: unknown): SeedErrors {
  const cells: Record<string, string> = {}
  let rows: string | undefined
  if (fields && typeof fields === "object") {
    for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
      const text = Array.isArray(value) ? value.join(" ") : String(value)
      const m = /^rows\.(\d+)\.(sku|name|price|on_hand)$/.exec(key)
      if (m) cells[`${m[1]}.${m[2]}`] = text
      else rows = rows ? `${rows} ${text}` : text
    }
  }
  return { rows, cells }
}

/** Изменены ли данные относительно исходного примера (для подписи на «Складе»). */
export function describeOriginal(original: SeedRow[]) {
  return original.map((r) => `${r.sku} — ${r.on_hand} шт.`).join(", ")
}
