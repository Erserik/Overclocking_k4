// Клиент API «Резерв+». Ответы 4xx по делу (дефицит, конфликт ключа, ошибка ввода) — не исключения,
// а исходы: экран показывает каждый по-своему. «Ответа нет» (сеть, таймаут, 5xx) — отдельный исход:
// сервер мог успеть выполнить запрос, поэтому повтор идёт только с тем же ключом.
// «Нужно войти» (401) — тоже отдельно: запрос не выполнен, приложение показывает экран входа.

import { isAuthRequired, readCookie } from "./auth"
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
import type { SeedRow } from "./seed"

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

  /** Сервер не пустил без входа — запрос не выполнен. */
  get authRequired(): boolean {
    return isAuthRequired(this.status, this.body)
  }
}

const AUTH_EVENT = "reserve:auth-required"

/** Любой запрос получил «нужно войти» (сессии нет или она закончилась) — экран входа подписан на это. */
export function onAuthRequired(cb: () => void) {
  window.addEventListener(AUTH_EVENT, cb)
  return () => window.removeEventListener(AUTH_EVENT, cb)
}

type Sent<T> = { status: number; data: T }

function httpMessage(status: number): string {
  if (status >= 500) return `Сервер ответил ошибкой ${status}`
  if (status === 401) return "Нужно войти"
  if (status === 404) return "Не найдено"
  return `Ошибка ${status}`
}

async function send<T>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, timeoutMs = 15000): Promise<Sent<T>> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const headers: Record<string, string> = { Accept: "application/json" }
    if (body !== undefined) headers["Content-Type"] = "application/json"
    // Django проверяет CSRF у записей вошедшего пользователя: токен — из cookie csrftoken, которую ставит сервер
    const csrf = method === "GET" ? null : readCookie(document.cookie, "csrftoken")
    if (csrf) headers["X-CSRFToken"] = csrf
    let res: Response
    try {
      res = await fetch(`${BASE}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "same-origin",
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
      const err = new ApiError(res.status, b, (typeof b?.message === "string" && b.message) || httpMessage(res.status))
      // Ответы самого входа (неверный пароль) экран входа разбирает сам
      if (err.authRequired && !path.startsWith("/auth/")) window.dispatchEvent(new Event(AUTH_EVENT))
      throw err
    }
    return { status: res.status, data: data as T }
  } finally {
    clearTimeout(timer)
  }
}

const get = async <T>(path: string) => (await send<T>("GET", path)).data

// ── Вход ──────────────────────────────────────────────────────────────────────────────────────────────

export type Me = { username: string }

/** Кто вошёл. 401 — никто; 404 — сервер без входа (старая версия), пускаем как раньше. */
export const getMe = () => get<Me>("/auth/me/")

export async function login(username: string, password: string) {
  return (await send<Me | null>("POST", "/auth/login/", { username, password })).data
}

export async function logout() {
  await send<unknown>("POST", "/auth/logout/", {})
}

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

// ── Исходные данные склада: с них начинается склад и «Чистый склад» ──────────────────────────────────────
export type SeedState = { rows: SeedRow[]; custom: boolean; original: SeedRow[]; products?: Product[] }
type SeedPayload = { sku: string; name: string; price: number | string; on_hand: number | string }[]

export const getSeed = () => get<SeedState>("/seed/")

/** Заменить исходные данные и начать склад заново (заказы и журнал очищаются). 400 — ошибки по полям. */
export async function putSeed(rows: SeedPayload) {
  return (await send<SeedState>("PUT", "/seed/", { rows })).data
}

/** Вернуть исходный пример N1, P1, F1 и начать склад заново. */
export async function restoreSeed() {
  return (await send<SeedState>("DELETE", "/seed/")).data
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
