// Заказы: статусы, строки «заказано / выдано / в резерве», отмена, выдача всего или части.
// У каждой операции свой ключ op_id: он записывается во вкладке ДО запроса, поэтому повтор после обрыва
// связи или обновления страницы идёт с тем же ключом и склад второй раз не меняется.

import { useQueryClient } from "@tanstack/react-query"
import { Ban, ClipboardList, History, KeyRound, Loader2, PackageCheck, PackageMinus, Repeat, Unplug } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { toast } from "sonner"

import { KeyText, ManagerTag, PageHeader, StatusChip } from "@/components/app/bits"
import ConfirmDialog from "@/components/shared/ConfirmDialog"
import EmptyState from "@/components/shared/EmptyState"
import HeaderStat from "@/components/shared/HeaderStat"
import SearchInput from "@/components/shared/SearchInput"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import * as api from "@/lib/api"
import type { OpOutcome } from "@/lib/api"
import { int, money, shortKey, time, units } from "@/lib/format"
import { useManager } from "@/lib/manager"
import { qk, useOrders, useStockChanged } from "@/lib/queries"
import { href, replaceParams, useRoute } from "@/lib/router"
import { useStoredState } from "@/lib/storage"
import { onReset } from "@/lib/sync"
import type { LineInput, Order, OverIssueLine, Product } from "@/lib/types"
import { cn } from "@/lib/utils"
import { opId } from "@/lib/uuid"

export const OPS_KEY = "reserve:ops"

type OpKind = "issue" | "cancel"
type OpRecord = { kind: OpKind; op_id: string; lines?: LineInput[]; at: string; result?: string }
/** По заказу: операция в пути (ответа нет) и последняя завершённая. */
type OpsMap = Record<string, { pending?: OpRecord; last?: OpRecord }>

const ACTIVE = new Set(["reserved", "partially_issued"])

function remainingUnits(o: Order) {
  return o.lines.reduce((s, l) => s + Math.max(0, l.ordered - l.issued), 0)
}

function sameLines(a?: LineInput[], b?: LineInput[]) {
  const norm = (x?: LineInput[]) => JSON.stringify((x ?? []).map((l) => [l.sku, l.qty]).sort())
  return (a == null && b == null) || norm(a) === norm(b)
}

function describeOp(op: OpRecord) {
  if (op.kind === "cancel") return "отмена"
  if (!op.lines) return "выдача всего"
  return `выдача ${op.lines.map((l) => `${l.sku}×${l.qty}`).join(", ")}`
}

function stockSnapshot(list: Product[] | undefined) {
  return JSON.stringify((list ?? []).map((p) => [p.sku, p.on_hand, p.reserved]))
}

// ── Операции над заказами ─────────────────────────────────────────────────────────────────────────

function useOrderOps() {
  const { manager } = useManager()
  const changed = useStockChanged()
  const qc = useQueryClient()
  const [ops, setOps] = useStoredState<OpsMap>(OPS_KEY, () => ({}))
  const [busy, setBusy] = useState<Record<number, OpKind | "replay">>({})
  const inflight = useRef(new Set<number>())

  useEffect(() => onReset(() => setOps({})), [setOps])

  const mark = (id: number, v: OpKind | "replay" | null) =>
    setBusy((b) => {
      const n = { ...b }
      if (v) n[id] = v
      else delete n[id]
      return n
    })

  async function run(order: Order, kind: OpKind, lines?: LineInput[], wantedOpId?: string): Promise<OpOutcome | null> {
    if (inflight.current.has(order.id)) return null
    const pending = ops[order.id]?.pending
    const op_id =
      wantedOpId?.trim() ||
      (pending && pending.kind === kind && sameLines(pending.lines, lines) ? pending.op_id : opId(kind === "issue" ? "E" : "C"))
    const rec: OpRecord = { kind, op_id, lines, at: new Date().toISOString() }

    inflight.current.add(order.id)
    mark(order.id, kind)
    // ключ операции записан ДО запроса — переживёт обрыв связи и обновление страницы
    setOps((m) => ({ ...m, [order.id]: { ...m[order.id], pending: rec } }))
    let outcome: OpOutcome
    try {
      outcome =
        kind === "issue"
          ? await api.issueOrder(order.id, { op_id, lines, session: manager })
          : await api.cancelOrder(order.id, { op_id, session: manager })
    } finally {
      inflight.current.delete(order.id)
      mark(order.id, null)
    }
    changed()

    const what = kind === "cancel" ? "Отмена" : "Выдача"
    switch (outcome.kind) {
      case "done":
      case "replayed":
      case "noop":
        setOps((m) => ({ ...m, [order.id]: { last: { ...rec, result: outcome.kind } } }))
        if (outcome.kind === "done")
          toast.success(kind === "cancel" ? `Заказ ${order.number} отменён — резерв освобождён` : `Выдано по заказу ${order.number} (${op_id})`)
        else if (outcome.kind === "replayed") toast.info(`${what} ${op_id} уже выполнена — склад не изменился`)
        else toast.info(`По заказу ${order.number} выдавать нечего — склад не изменился`)
        break
      case "lost":
        toast.warning(`${what}: ответ не получен. Повторите — ключ ${op_id} тот же, дважды не спишется`)
        break
      default:
        setOps((m) => ({ ...m, [order.id]: { ...m[order.id], pending: undefined } }))
        if (outcome.kind === "over_issue") toast.error("Больше остатка по заказу — операция отклонена целиком")
        else if (outcome.kind === "key_conflict") toast.error(outcome.message)
        else toast.error(outcome.message)
    }
    return outcome
  }

  /** Для показа жюри: повторить последнюю выполненную операцию с тем же op_id — склад не должен измениться. */
  async function replayLast(order: Order) {
    const last = ops[order.id]?.last
    if (!last || inflight.current.has(order.id)) return
    inflight.current.add(order.id)
    mark(order.id, "replay")
    try {
      const before = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
      const outcome =
        last.kind === "issue"
          ? await api.issueOrder(order.id, { op_id: last.op_id, lines: last.lines, session: manager })
          : await api.cancelOrder(order.id, { op_id: last.op_id, session: manager })
      const after = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
      changed()
      const same = before === after
      if (outcome.kind === "replayed" && same) toast.success(`Повтор ${last.op_id}: сервер ответил «уже выполнено», склад не изменился`)
      else if (outcome.kind === "replayed" || outcome.kind === "noop") toast.info(`Повтор ${last.op_id}: ${same ? "склад не изменился" : "склад изменился — смотрите журнал"}`)
      else if (outcome.kind === "lost") toast.warning("Повтор: ответ не получен")
      else toast.error(`Повтор ${last.op_id}: ${"message" in outcome ? outcome.message : outcome.kind}`)
    } finally {
      inflight.current.delete(order.id)
      mark(order.id, null)
    }
  }

  /** Для показа жюри: повторить подтверждение заказа с его ключом — вернётся тот же заказ. */
  async function replayConfirm(order: Order) {
    if (!order.key || inflight.current.has(order.id)) return
    inflight.current.add(order.id)
    mark(order.id, "replay")
    try {
      const before = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
      const outcome = await api.confirmOrder({
        key: order.key,
        lines: order.lines.map((l) => ({ sku: l.sku, qty: l.ordered })),
        session: manager,
      })
      const after = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
      changed()
      if ((outcome.kind === "replayed" || outcome.kind === "created") && outcome.order.id === order.id && before === after)
        toast.success(`Повтор подтверждения: тот же заказ ${outcome.order.number} (ID ${outcome.order.id}), склад не изменился`)
      else toast.error(`Повтор подтверждения: ${outcome.kind}`)
    } finally {
      inflight.current.delete(order.id)
      mark(order.id, null)
    }
  }

  return { ops, busy, run, replayLast, replayConfirm }
}

// ── Частичная выдача ──────────────────────────────────────────────────────────────────────────────

function IssueForm({
  order,
  initialOpId,
  initialLines,
  busy,
  onSubmit,
  onCancel,
}: {
  order: Order
  initialOpId: string
  initialLines?: LineInput[]
  busy: boolean
  onSubmit: (opId: string, lines: LineInput[]) => Promise<OpOutcome | null>
  onCancel: () => void
}) {
  const open = order.lines.filter((l) => l.ordered - l.issued > 0)
  const [opText, setOpText] = useState(initialOpId)
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(open.map((l) => [l.sku, String(initialLines?.find((x) => x.sku === l.sku)?.qty ?? "")])),
  )
  const [over, setOver] = useState<OverIssueLine[]>([])
  const [error, setError] = useState<string | null>(null)
  const [lost, setLost] = useState(false)

  const parsed = open.map((l) => {
    const t = (qty[l.sku] ?? "").trim()
    const ok = t === "" || /^\d+$/.test(t)
    return { line: l, text: t, ok, n: ok && t !== "" ? Number(t) : 0, remaining: l.ordered - l.issued }
  })
  const lines = parsed.filter((p) => p.ok && p.n > 0).map((p) => ({ sku: p.line.sku, qty: p.n }))
  const invalid = parsed.some((p) => !p.ok)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (invalid) return setError("Количество — целое число, 0 или больше")
    if (lines.length === 0) return setError("Укажите количество хотя бы в одной строке")
    if (!opText.trim()) return setError("Укажите ключ операции")
    setError(null)
    setOver([])
    const outcome = await onSubmit(opText.trim(), lines)
    if (!outcome) return
    if (outcome.kind === "over_issue") setOver(outcome.lines)
    else if (outcome.kind === "lost") setLost(true)
    else if (outcome.kind === "key_conflict") setError(`${outcome.message}. Задайте другой ключ — эта выдача ещё не выполнена.`)
    else if (outcome.kind === "validation") setError(Object.values(outcome.fields).join("; ") || outcome.message)
    else if (outcome.kind === "rejected") setError(outcome.message)
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="op-id" className="text-xs text-muted-foreground">
          <KeyRound className="size-3.5" />
          Ключ операции — повтор с ним склад не меняет; можно ввести свой, например E1
        </Label>
        <Input id="op-id" value={opText} onChange={(e) => setOpText(e.target.value)} className="font-mono" autoComplete="off" disabled={busy} />
      </div>

      <ul className="divide-y rounded-lg border">
        {parsed.map((p) => {
          const o = over.find((x) => x.sku === p.line.sku)
          const tooMany = p.ok && p.n > p.remaining
          return (
            <li key={p.line.sku} className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-center gap-3 p-3">
              <div className="min-w-0">
                <div className="text-sm">
                  <span className="font-semibold">{p.line.sku}</span> {p.line.name}
                </div>
                <div className="text-xs text-muted-foreground">
                  заказано {int(p.line.ordered)} · выдано {int(p.line.issued)} · в резерве{" "}
                  <span className="num font-semibold text-foreground">{int(p.remaining)}</span>
                </div>
                {!p.ok && <div className="text-xs font-medium text-destructive">Целое число, 0 или больше</div>}
                {o && (
                  <div className="text-xs font-medium text-destructive">
                    Сервер: запрошено {int(o.requested)}, осталось {int(o.remaining)}
                  </div>
                )}
                {!o && tooMany && (
                  <div className="text-xs text-warning-ink">Больше остатка — сервер отклонит всю операцию</div>
                )}
              </div>
              <Input
                inputMode="numeric"
                placeholder="0"
                aria-label={`Выдать ${p.line.sku}`}
                aria-invalid={!p.ok || !!o ? true : undefined}
                value={qty[p.line.sku] ?? ""}
                onChange={(e) => setQty((q) => ({ ...q, [p.line.sku]: e.target.value }))}
                className="num text-right"
                disabled={busy}
              />
            </li>
          )
        })}
      </ul>

      {over.length > 0 && (
        <p className="rounded-lg border border-destructive/40 bg-destructive/8 p-3 text-sm">
          Операция отклонена целиком: ни одна строка не выдана, склад не изменился.
        </p>
      )}
      {lost && (
        <p className="flex gap-2 rounded-lg border border-warning/60 bg-warning/12 p-3 text-sm">
          <Unplug className="mt-0.5 size-4 shrink-0" />
          Ответ не получен. Нажмите «Повторить выдачу» — ключ {opText} тот же, второй раз не спишется.
        </p>
      )}
      {error && <p className="text-sm font-medium text-destructive">{error}</p>}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Закрыть
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : lost ? <Repeat /> : <PackageMinus />}
          {lost ? "Повторить выдачу" : `Выдать ${lines.length ? units(lines.reduce((s, l) => s + l.qty, 0)) : ""}`.trim()}
        </Button>
      </DialogFooter>
    </form>
  )
}

// ── Карточка заказа ───────────────────────────────────────────────────────────────────────────────

function OrderCard({
  order,
  focused,
  ops,
  busy,
  onIssueAll,
  onPartial,
  onCancel,
  onReplayLast,
  onReplayConfirm,
}: {
  order: Order
  focused: boolean
  ops?: { pending?: OpRecord; last?: OpRecord }
  busy?: OpKind | "replay"
  onIssueAll: () => void
  onPartial: () => void
  onCancel: () => void
  onReplayLast: () => void
  onReplayConfirm: () => void
}) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "center", behavior: "smooth" })
  }, [focused])

  const active = ACTIVE.has(order.status)
  const left = remainingUnits(order)
  const pending = ops?.pending
  const last = ops?.last

  return (
    <article
      ref={ref}
      id={`order-${order.id}`}
      className={cn(
        "min-w-0 rounded-xl border bg-card shadow-sm transition-shadow",
        focused && "ring-2 ring-primary/60",
        order.status === "cancelled" && "opacity-80",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 pt-4">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg leading-none font-bold">{order.number}</h2>
            <StatusChip status={order.status} label={order.status_label} />
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <ManagerTag session={order.session} />
            <span>{time(order.created_at)}</span>
            <span className="inline-flex items-center gap-1">
              ключ <KeyText value={shortKey(order.key, 10)} className="text-[11px]" />
            </span>
          </div>
        </div>
        <div className="num text-lg font-bold">{money(order.total)}</div>
      </header>

      <div className="px-4 pt-3">
        <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,4rem)] gap-x-2 border-b pb-1.5 text-[11px] text-muted-foreground sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)]">
          <span>Товар</span>
          <span className="text-right">Заказано</span>
          <span className="text-right">Выдано</span>
          <span className="text-right">В резерве</span>
        </div>
        <ul>
          {order.lines.map((l) => (
            <li
              key={l.sku}
              className="grid grid-cols-[minmax(0,1fr)_repeat(3,4rem)] items-baseline gap-x-2 border-b py-1.5 text-sm last:border-0 sm:grid-cols-[minmax(0,1fr)_repeat(3,5.5rem)]"
            >
              <span className="min-w-0 truncate">
                <span className="font-semibold">{l.sku}</span> <span className="text-muted-foreground">{l.name}</span>
              </span>
              <span className="num text-right">{int(l.ordered)}</span>
              <span className="num text-right">{int(l.issued)}</span>
              <span className={cn("num text-right font-semibold", l.reserved > 0 ? "text-foreground" : "text-muted-foreground")}>
                {int(l.reserved)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {pending && (
        <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/60 bg-warning/12 px-3 py-2 text-sm">
          <span className="flex min-w-0 items-start gap-2">
            <Unplug className="mt-0.5 size-4 shrink-0" />
            <span>
              {busy ? "Отправляем" : "Ответ не получен"}: {describeOp(pending)}, ключ <KeyText value={pending.op_id} />
            </span>
          </span>
          {!busy && (
            <Button size="sm" variant="outline" onClick={pending.kind === "cancel" ? onCancel : pending.lines ? onPartial : onIssueAll}>
              <Repeat />
              Повторить с тем же ключом
            </Button>
          )}
        </div>
      )}

      <footer className="space-y-3 p-4">
        {active ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={onIssueAll} disabled={!!busy || left === 0}>
              {busy === "issue" && !pending?.lines ? <Loader2 className="animate-spin" /> : <PackageCheck />}
              Выдать всё · {units(left)}
            </Button>
            <Button size="sm" variant="outline" onClick={onPartial} disabled={!!busy}>
              <PackageMinus />
              Выдать частично
            </Button>
            <Button size="sm" variant="outline" onClick={onCancel} disabled={!!busy} className="text-destructive hover:text-destructive">
              {busy === "cancel" ? <Loader2 className="animate-spin" /> : <Ban />}
              Отменить
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {order.status === "issued" ? "Выдан полностью — резерв снят." : "Отменён — невыданный резерв освобождён."}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-3 text-xs text-muted-foreground">
          {last && (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              Последняя операция: {describeOp(last)} <KeyText value={last.op_id} className="text-[11px]" /> ·{" "}
              {last.result === "replayed" ? "повтор" : last.result === "noop" ? "нечего выдавать" : "выполнена"} {time(last.at)}
              <button
                type="button"
                onClick={onReplayLast}
                disabled={!!busy}
                className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"
              >
                {busy === "replay" ? <Loader2 className="size-3.5 animate-spin" /> : <Repeat className="size-3.5" />}
                Повторить запрос
              </button>
            </span>
          )}
          {order.key && (
            <button
              type="button"
              onClick={onReplayConfirm}
              disabled={!!busy}
              className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"
            >
              <Repeat className="size-3.5" />
              Повторить подтверждение
            </button>
          )}
          <a href={href("journal", { order: order.id })} className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
            <History className="size-3.5" />
            Журнал заказа
          </a>
        </div>
      </footer>
    </article>
  )
}

// ── Экран ─────────────────────────────────────────────────────────────────────────────────────────

const FILTERS = [
  { key: "all", label: "Все" },
  { key: "active", label: "Активные" },
  { key: "issued", label: "Выданные" },
  { key: "cancelled", label: "Отменённые" },
] as const
type FilterKey = (typeof FILTERS)[number]["key"]

export function OrdersPage() {
  const { params } = useRoute()
  const orders = useOrders()
  const { ops, busy, run, replayLast, replayConfirm } = useOrderOps()
  const filter = (FILTERS.find((f) => f.key === params.get("show"))?.key ?? "all") as FilterKey
  const focus = Number(params.get("focus") ?? "") || null

  const [query, setQuery] = useState("")
  const [cancelFor, setCancelFor] = useState<Order | null>(null)
  const [issueFor, setIssueFor] = useState<{ order: Order; opId: string; lines?: LineInput[] } | null>(null)

  const all = orders.data ?? []
  const list = useMemo(() => {
    // Поиск: номер (З-0001, 3-0001 или 1), менеджер, товар
    const words = query.toLowerCase().replace(/ё/g, "е").replace(/3-/g, "з-").split(/\s+/).filter(Boolean)
    return all.filter((o) => {
      const byStatus =
        filter === "all" ? true : filter === "active" ? ACTIVE.has(o.status) : filter === "issued" ? o.status === "issued" : o.status === "cancelled"
      if (!byStatus) return false
      if (!words.length) return true
      const hay = [o.number, String(o.id), o.session, o.status_label, ...o.lines.flatMap((l) => [l.sku, l.name])].join(" ").toLowerCase().replace(/ё/g, "е")
      return words.every((w) => hay.includes(w))
    })
  }, [all, filter, query])
  const counts = useMemo(
    () => ({
      all: all.length,
      active: all.filter((o) => ACTIVE.has(o.status)).length,
      issued: all.filter((o) => o.status === "issued").length,
      cancelled: all.filter((o) => o.status === "cancelled").length,
    }),
    [all],
  )

  const openPartial = (order: Order) => {
    const pending = ops[order.id]?.pending
    // op_id создаётся при открытии диалога; незавершённая частичная выдача открывается с тем же ключом и составом
    if (pending && pending.kind === "issue" && pending.lines) setIssueFor({ order, opId: pending.op_id, lines: pending.lines })
    else setIssueFor({ order, opId: opId("E") })
  }

  const issueOrder = issueFor ? (all.find((o) => o.id === issueFor.order.id) ?? issueFor.order) : null

  return (
    <div className="space-y-5">
      <PageHeader
        title="Заказы"
        description="Каждая операция — один раз: у выдачи и отмены свой ключ, повтор с ним склад не меняет. Отмена после частичной выдачи освобождает только невыданное."
        actions={
          counts.all > 0 ? (
            <>
              <HeaderStat label="Активных" value={counts.active} dotClass="bg-status-reserved" />
              <HeaderStat label="В резерве" value={`${units(all.filter((o) => ACTIVE.has(o.status)).reduce((n, o) => n + remainingUnits(o), 0))}`} dotClass="bg-unit-reserved" />
            </>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3">
      <SearchInput value={query} onChange={setQuery} placeholder="Номер заказа, менеджер или товар" size="sm" className="max-w-xs" />
      <div role="tablist" aria-label="Какие заказы показать" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => replaceParams("orders", { show: f.key === "all" ? null : f.key })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              filter === f.key ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}
            <span className="num text-xs opacity-80">{counts[f.key]}</span>
          </button>
        ))}
      </div>
      </div>

      {orders.isPending ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-44 w-full rounded-xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <EmptyState
            icon={ClipboardList}
            title={all.length === 0 ? "Заказов пока нет" : query ? "Ничего не нашлось" : "В этом разделе заказов нет"}
            hint={all.length === 0 ? "Подтвердите первый — он появится здесь со статусом «В резерве»." : query ? "Проверьте номер или очистите поиск." : "Выберите другой фильтр выше."}
          >
            {all.length === 0 && (
              <Button asChild size="sm">
                <a href={href("order")}>Новый заказ</a>
              </Button>
            )}
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-4">
          {list.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              focused={focus === o.id}
              ops={ops[o.id]}
              busy={busy[o.id]}
              onIssueAll={() => void run(o, "issue")}
              onPartial={() => openPartial(o)}
              onCancel={() => {
                const pending = ops[o.id]?.pending
                if (pending?.kind === "cancel") void run(o, "cancel")
                else setCancelFor(o)
              }}
              onReplayLast={() => void replayLast(o)}
              onReplayConfirm={() => void replayConfirm(o)}
            />
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!cancelFor}
        onOpenChange={(v) => !v && setCancelFor(null)}
        icon={Ban}
        title={`Отменить заказ ${cancelFor?.number ?? ""}?`}
        description={`Невыданный резерв (${units(cancelFor ? remainingUnits(cancelFor) : 0)}) вернётся в доступное. Уже выданное остаётся выданным.`}
        confirmLabel="Отменить заказ"
        cancelLabel="Не отменять"
        onConfirm={() => {
          if (cancelFor) void run(cancelFor, "cancel")
          setCancelFor(null)
        }}
      />

      <Dialog open={!!issueFor} onOpenChange={(v) => !v && setIssueFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Выдать частично — {issueOrder?.number}</DialogTitle>
            <DialogDescription>
              Если хоть одна строка больше остатка по заказу, сервер отклонит всю операцию и склад не изменится.
            </DialogDescription>
          </DialogHeader>
          {issueFor && issueOrder && (
            <IssueForm
              key={`${issueFor.order.id}-${issueFor.opId}`}
              order={issueOrder}
              initialOpId={issueFor.opId}
              initialLines={issueFor.lines}
              busy={busy[issueOrder.id] === "issue"}
              onCancel={() => setIssueFor(null)}
              onSubmit={async (op, lines) => {
                const outcome = await run(issueOrder, "issue", lines, op)
                if (outcome && (outcome.kind === "done" || outcome.kind === "replayed" || outcome.kind === "noop")) setIssueFor(null)
                return outcome
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
