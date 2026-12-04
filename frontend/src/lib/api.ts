// Клиент API «Резерв+». Ответы 4xx по делу (дефицит, конфликт ключа, ошибка ввода) — не исключения,
// а исходы: экран показывает каждый по-своему. «Ответа нет» (сеть, таймаут, 5xx) — отдельный исход:
// сервер мог успеть выполнить запрос, поэтому повтор идёт только с тем же ключом.

import type {
  ArenaMode,
  ArenaOrder,
  ArenaRaceResponse,
  ArenaReplayResponse,
  CheckResult,
  DeficitItem,
  Experiment,
  JournalEntry,
  LineInput,
  Order,
  OverIssueLine,
  Product,
} from "./types"

const BASE = ((import.meta.env.VITE_API_BASE as string | undefined) ?? "/api").replace(/\/$/, "")

type ErrorBody = { error?: string; message?: string; [k: string]: unknown }

export class ApiError extends Error {
  /** 0 — ответа нет (сеть или таймаут). */
  readonly status: number
  readonly body: ErrorBody | null

  constructor(status: number, body: ErrorBody | null, message: string) {
    super(message)
    this.status = status
    this.body = body
  }

  get code(): string {
    return this.body?.error ?? (this.status === 0 ? "no_response" : `http_${this.status}`)
  }

  /** Исход неизвестен: запрос мог дойти до сервера и выполниться. */
  get outcomeUnknown(): boolean {
    return this.status === 0 || this.status >= 500
  }
}

type Sent<T> = { status: number; data: T }

function httpMessage(status: number): string {
  if (status >= 500) return `Сервер ответил ошибкой ${status}`
  if (status === 404) return "Не найдено"
  return `Ошибка ${status}`
}

async function send<T>(method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 15000): Promise<Sent<T>> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let res: Response
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      })
    } catch {
      throw new ApiError(0, null, ctrl.signal.aborted ? "Сервер не ответил вовремя" : "Нет связи с сервером")
    }
    let text = ""
    try {
      text = await res.text()
    } catch {
      throw new ApiError(0, null, "Ответ сервера оборвался")
    }
    let data: unknown = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = null
      }
    }
    if (!res.ok) {
      const b = data && typeof data === "object" && !Array.isArray(data) ? (data as ErrorBody) : null
      throw new ApiError(res.status, b, (typeof b?.message === "string" && b.message) || httpMessage(res.status))
    }
    return { status: res.status, data: data as T }
  } finally {
    clearTimeout(timer)
  }
}

const get = async <T>(path: string) => (await send<T>("GET", path)).data

// ── Чтение ────────────────────────────────────────────────────────────────────────────────────────────

export const getProducts = () => get<Product[]>("/products/")
export const getOrders = () => get<Order[]>("/orders/")
export const getOrder = (id: number) => get<Order>(`/orders/${id}/`)
export const getCheck = () => get<CheckResult>("/check/")
export const getExperiment = () => get<Experiment>("/experiment/")

export function getJournal(filter: { sku?: string; order?: number | string; after?: number } = {}) {
  const q = new URLSearchParams()
  if (filter.sku) q.set("sku", filter.sku)
  if (filter.order != null && filter.order !== "") q.set("order", String(filter.order))
  // after — только события новее этого id, по порядку (лента уведомлений)
  if (filter.after != null) q.set("after", String(filter.after))
  const s = q.toString()
  return get<JournalEntry[]>(`/journal/${s ? `?${s}` : ""}`)
}

export async function resetStock() {
  return (await send<{ ok: boolean; products: Product[] }>("POST", "/reset/", {})).data
}

// ── Подтверждение заказа ──────────────────────────────────────────────────────────────────────────────

export type ConfirmOutcome =
  | { kind: "created"; order: Order }
  | { kind: "replayed"; order: Order }
  | { kind: "deficit"; deficits: DeficitItem[] }
  | { kind: "key_conflict"; orderId: number | null; message: string }
  | { kind: "validation"; fields: Record<string, string> }
  | { kind: "lost"; message: string }
  | { kind: "error"; status: number; message: string }

export type ConfirmRequest = { lines: LineInput[]; key: string; session: string }

export async function confirmOrder(req: ConfirmRequest): Promise<ConfirmOutcome> {
  try {
    const { status, data } = await send<Order>("POST", "/orders/", req)
    return data.replayed || status === 200 ? { kind: "replayed", order: data } : { kind: "created", order: data }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    if (e.outcomeUnknown) return { kind: "lost", message: e.message }
    const b = e.body ?? {}
    if (b.error === "deficit") return { kind: "deficit", deficits: (b.deficits as DeficitItem[]) ?? [] }
    if (b.error === "key_conflict")
      return { kind: "key_conflict", orderId: (b.order_id as number | null) ?? null, message: e.message }
    if (b.error === "validation") return { kind: "validation", fields: (b.fields as Record<string, string>) ?? {} }
    return { kind: "error", status: e.status, message: e.message }
  }
}

// ── Выдача и отмена ───────────────────────────────────────────────────────────────────────────────────

export type OpOutcome =
  | { kind: "done"; order: Order }
  | { kind: "replayed"; order: Order }
  | { kind: "noop"; order: Order }
  | { kind: "over_issue"; lines: OverIssueLine[]; message: string }
  | { kind: "key_conflict"; message: string }
  | { kind: "validation"; fields: Record<string, string>; message: string }
  | { kind: "rejected"; code: string; message: string }
  | { kind: "lost"; message: string }

async function orderOp(path: string, body: Record<string, unknown>): Promise<OpOutcome> {
  try {
    const { data } = await send<Order>("POST", path, body)
    if (data.replayed) return { kind: "replayed", order: data }
    if (data.noop) return { kind: "noop", order: data }
    return { kind: "done", order: data }
  } catch (e) {
    if (!(e instanceof ApiError)) throw e
    if (e.outcomeUnknown) return { kind: "lost", message: e.message }
    const b = e.body ?? {}
    if (b.error === "over_issue")
      return { kind: "over_issue", lines: (b.lines as OverIssueLine[]) ?? [], message: e.message }
    if (b.error === "key_conflict") return { kind: "key_conflict", message: e.message }
    if (b.error === "validation")
      return { kind: "validation", fields: (b.fields as Record<string, string>) ?? {}, message: e.message }
    return { kind: "rejected", code: e.code, message: e.message }
  }
}

export type IssueRequest = { op_id: string; lines?: LineInput[]; session: string }
export type CancelRequest = { op_id: string; session: string }

export const issueOrder = (id: number, req: IssueRequest) => orderOp(`/orders/${id}/issue/`, req)
export const cancelOrder = (id: number, req: CancelRequest) => orderOp(`/orders/${id}/cancel/`, req)

// ── Арена ─────────────────────────────────────────────────────────────────────────────────────────────

export type RaceRequest = {
  mode: ArenaMode
  order: ArenaOrder
  x: { lines: LineInput[] }
  y: { lines: LineInput[] }
  reset: boolean
}

export async function arenaRace(req: RaceRequest) {
  return (await send<ArenaRaceResponse>("POST", "/arena/race/", req, 30000)).data
}

export async function arenaReplay(req: { mode: ArenaMode; key: string; lines: LineInput[]; session?: string }) {
  return (await send<ArenaReplayResponse>("POST", "/arena/replay/", req, 30000)).data
}
