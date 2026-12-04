// Черновик заказа в sessionStorage вкладки: строки, ключ повтора, фаза и последний ответ сервера.

import type { ConfirmOutcome } from "./api"
import type { DraftRow } from "./draft"
import { readStored, writeStored } from "./storage"
import type { LineInput, Order, Product } from "./types"
import { uuid } from "./uuid"

/** editing — ещё не отправляли или сервер отказал; unknown — отправили, ответа нет; done — заказ подтверждён. */
export type Phase = "editing" | "unknown" | "done"

export type Outcome = (ConfirmOutcome | { kind: "lost"; message: string; simulated?: boolean }) & {
  at: string
  simulated?: boolean
  /** Итог «Повторить запрос» после успеха. */
  replay?: { sameId: boolean; stockSame: boolean | null }
}

export type DraftState = {
  key: string
  rows: DraftRow[]
  phase: Phase
  /** Состав, отправленный с этим ключом последним. */
  sent: LineInput[] | null
  order: Order | null
  outcome: Outcome | null
  serverFields: Record<string, string>
}

export const DRAFT_KEY = "reserve:draft"

export function newRow(sku = ""): DraftRow {
  return { id: uuid(), sku, qty: "1", lastQty: 1 }
}

export function newDraft(products?: Product[], rows?: DraftRow[]): DraftState {
  return {
    key: uuid(),
    rows: rows ?? [newRow(products?.[0]?.sku ?? "")],
    phase: "editing",
    sent: null,
    order: null,
    outcome: null,
    serverFields: {},
  }
}

/** После «Чистого склада» заказы удалены: отправленный черновик начинается заново с новым ключом, строки остаются. */
export function draftAfterReset(d: DraftState): DraftState {
  if (d.phase === "editing" && !d.sent) return d
  return newDraft(undefined, d.rows.map((r) => ({ ...r, id: uuid() })))
}

export function resetStoredDraft() {
  const d = readStored<DraftState | null>(DRAFT_KEY, null)
  if (d) writeStored(DRAFT_KEY, draftAfterReset(d))
}
