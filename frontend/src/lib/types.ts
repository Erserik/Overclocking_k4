// Типы ответов API «Резерв+» — по docs/API.md и живым ответам бэкенда.

export type Product = {
  sku: string
  name: string
  price: number
  on_hand: number
  reserved: number
  available: number
}

export type OrderStatus = "reserved" | "partially_issued" | "issued" | "cancelled"

export type OrderLine = {
  sku: string
  name: string
  price: number
  ordered: number
  issued: number
  reserved: number
  sum: number
}

export type Order = {
  id: number
  number: string
  status: OrderStatus
  status_label: string
  total: number
  key: string
  session: string
  created_at: string
  lines: OrderLine[]
  replayed?: boolean
  noop?: boolean
}

export type LineInput = { sku: string; qty: number }

export type DeficitItem = {
  sku: string
  name?: string
  requested: number
  available: number
  short: number
}

export type OverIssueLine = { sku: string; requested: number; remaining: number }

export type JournalOp = "reserve" | "issue" | "cancel" | "reject" | "reset"

export type JournalEntry = {
  id: number
  at: string
  order_id: number | null
  order_number: string
  op: JournalOp | string
  op_label: string
  op_key: string
  session: string
  sku: string
  d_on_hand: number
  d_reserved: number
  on_hand_after: number
  reserved_after: number
  available_after: number
  note: string
}

export type CheckResult = {
  ok: boolean
  skus: { sku: string; on_hand?: number; reserved: number; sum_active: number; ok: boolean }[]
}

export type ArenaMode = "A" | "B" | "C"
export type ArenaOrder = "xy" | "yx" | "together"

export type ArenaEvent = {
  t_ms: number
  session: string
  event: string
  sku?: string
  value?: number
  detail?: string
  order?: string
}

export type ArenaResult = {
  session: "X" | "Y" | string
  manager?: string
  ok: boolean
  code?: number | null
  order_id: number | null
  order_number?: string | null
  error: string | null
  key?: string
  lines?: LineInput[]
  replayed?: boolean
}

export type StockRow = { sku: string; name?: string; price?: number; on_hand: number; reserved: number; available: number }

export type ArenaRaceResponse = {
  mode: ArenaMode
  order: ArenaOrder
  results: ArenaResult[]
  products: StockRow[]
  oversold: { sku: string; short: number }[]
  check?: CheckResult
  log: ArenaEvent[]
}

export type ArenaReplayResponse = {
  mode: ArenaMode
  result: ArenaResult & { op?: string }
  products: StockRow[]
  oversold: { sku: string; short: number }[]
  check?: CheckResult
  log: ArenaEvent[]
}

export type ExperimentSummary = {
  mode: ArenaMode | string
  correct: number
  runs: number
  max_deficit: number
  duplicates: number
  time_ms: number
}

export type ExperimentRow = {
  scenario: string
  scenario_name: string
  mode: ArenaMode | string
  order: ArenaOrder | string
  order_label: string
  expected: string
  actual: string
  correct: boolean
  deficit: number
  duplicates: number
  time_ms: number
  responses?: Record<string, string[]>
}

export type Experiment = {
  summary: ExperimentSummary[]
  rows: ExperimentRow[]
  failure_B?: { scenario: string; order: string; expected: string; actual: string; log: ArenaEvent[] } | null
}
