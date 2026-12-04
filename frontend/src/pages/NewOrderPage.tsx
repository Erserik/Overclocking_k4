// Новый заказ: строки «товар + количество», живое «доступно / не хватает», склейка одинаковых SKU, сумма.
// Ключ повтора создаётся один раз на черновик и хранится вместе с ним в sessionStorage вкладки:
// повторное нажатие, потерянный ответ или обновление страницы шлют тот же ключ — второго резерва не будет.

import { CircleAlert, CircleCheck, KeyRound, Loader2, Plus, Repeat, Send, Trash2, Unplug } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

import { KeyText, ManagerTag, PageHeader, Section, StatusChip } from "@/components/app/bits"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import * as api from "@/lib/api"
import type { ConfirmOutcome } from "@/lib/api"
import { analyzeDraft, linesPayload, validateDraft, withQtyText, type DraftRow } from "@/lib/draft"
import { DRAFT_KEY, draftAfterReset, newDraft, newRow, type DraftState, type Outcome, type Phase } from "@/lib/draftStore"
import { int, money, time, units } from "@/lib/format"
import { useManager } from "@/lib/manager"
import { qk, useOrders, useProducts, useStockChanged } from "@/lib/queries"
import { href } from "@/lib/router"
import { useStoredState } from "@/lib/storage"
import { onReset } from "@/lib/sync"
import type { DeficitItem, Order, Product } from "@/lib/types"
import { cn } from "@/lib/utils"
import { useQueryClient } from "@tanstack/react-query"

function stockSnapshot(list: Product[] | undefined) {
  return JSON.stringify((list ?? []).map((p) => [p.sku, p.on_hand, p.reserved]))
}

// ── Строка черновика ───────────────────────────────────────────────────────────────────────────────

function RowEditor({
  index,
  row,
  view,
  products,
  locked,
  confirmed,
  pending,
  skuError,
  qtyError,
  onChange,
  onRemove,
}: {
  index: number
  row: DraftRow
  view: ReturnType<typeof analyzeDraft>["rows"][number]
  products: Product[]
  locked: boolean
  confirmed: boolean
  /** Ответ на подтверждение не получен: остатки могли уже учесть резерв этого же заказа. */
  pending: boolean
  skuError?: string
  qtyError?: string
  onChange: (next: DraftRow) => void
  onRemove: () => void
}) {
  const qtyId = `qty-${row.id}`
  const hintId = `hint-${row.id}`
  return (
    <li className="space-y-1.5 py-3 first:pt-0 last:pb-0">
      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-start gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_auto]">
        <Select value={row.sku || undefined} onValueChange={(sku) => onChange({ ...row, sku })} disabled={locked}>
          <SelectTrigger
            aria-label={`Товар, строка ${index + 1}`}
            aria-invalid={skuError ? true : undefined}
            className="w-full"
          >
            <SelectValue placeholder="Выберите товар" />
          </SelectTrigger>
          <SelectContent>
            {products.map((p) => (
              <SelectItem key={p.sku} value={p.sku}>
                <span className="font-semibold">{p.sku}</span> · {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          id={qtyId}
          inputMode="numeric"
          autoComplete="off"
          aria-label={`Количество, строка ${index + 1}`}
          aria-invalid={qtyError ? true : undefined}
          aria-describedby={hintId}
          value={row.qty}
          disabled={locked}
          onChange={(e) => onChange(withQtyText(row, e.target.value))}
          className="num text-right"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Удалить строку ${index + 1}`}
          disabled={locked}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>

      <div id={hintId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
        <div className="min-w-0 space-y-0.5">
          {skuError && <p className="font-medium text-destructive">{skuError}</p>}
          {qtyError && (
            <p className="font-medium text-destructive">
              {qtyError}
              {view.qty != null && (
                <span className="font-normal text-muted-foreground"> · в расчёте последнее верное: {units(view.qty)}</span>
              )}
            </p>
          )}
          {confirmed && view.qty != null && <p className="font-medium text-success-ink">зарезервировано</p>}
          {pending && view.qty != null && (
            <p className="text-muted-foreground">
              ответа нет — остатки могли уже учесть этот заказ (доступно <span className="num font-semibold text-foreground">{int(view.available)}</span>)
            </p>
          )}
          {!confirmed && !pending && view.product && view.qty != null && (
            <p className="text-muted-foreground">
              доступно <span className="num font-semibold text-foreground">{int(view.available)}</span>
              {" · "}
              {view.short > 0 ? (
                <span className="font-semibold text-destructive">не хватает {int(view.short)}</span>
              ) : (
                <span className="font-medium text-success-ink">хватает</span>
              )}
              {view.duplicateOf != null && (
                <span>
                  {" · "}склеится со строкой {view.duplicateOf + 1}: всего {units(view.merged)}
                </span>
              )}
            </p>
          )}
        </div>
        {view.product && view.qty != null && (
          <span className="num shrink-0 text-muted-foreground">
            {int(view.qty)} × {money(view.product.price)} = <span className="font-semibold text-foreground">{money(view.sum)}</span>
          </span>
        )}
      </div>
    </li>
  )
}

// ── Ответ сервера ─────────────────────────────────────────────────────────────────────────────────

function DeficitTable({ deficits }: { deficits: DeficitItem[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          <th className="py-1.5 pr-2 font-medium">Товар</th>
          <th className="py-1.5 pr-2 text-right font-medium">Нужно</th>
          <th className="py-1.5 pr-2 text-right font-medium">Доступно</th>
          <th className="py-1.5 text-right font-medium">Не хватает</th>
        </tr>
      </thead>
      <tbody>
        {deficits.map((d) => {
          const short = Math.min(d.requested, Math.max(0, d.short))
          return (
            <tr key={d.sku} className="border-b last:border-0">
              <td className="py-1.5 pr-2">
                <span className="font-semibold">{d.sku}</span>{" "}
                <span className="text-xs text-muted-foreground">{d.name}</span>
              </td>
              <td className="num py-1.5 pr-2 text-right">{int(d.requested)}</td>
              <td className="num py-1.5 pr-2 text-right">
                {int(Math.max(0, d.available))}
                {d.available < 0 && <span className="block text-[11px] text-destructive">перепродано {int(-d.available)}</span>}
              </td>
              <td className="num py-1.5 text-right font-semibold text-destructive">{int(short)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Callout({ tone, icon, title, children }: { tone: "good" | "bad" | "warn" | "info"; icon: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "space-y-2 rounded-lg border p-3",
        tone === "good" && "border-success/35 bg-success/8",
        tone === "bad" && "border-destructive/40 bg-destructive/8",
        tone === "warn" && "border-warning/60 bg-warning/12",
        tone === "info" && "border-primary/30 bg-primary/6",
      )}
    >
      <div className="flex items-start gap-2 text-sm font-semibold">
        <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>
        <span>{title}</span>
      </div>
      {children && <div className="space-y-2 pl-6 text-sm">{children}</div>}
    </div>
  )
}

function OutcomeView({
  outcome,
  phase,
  merged,
  onNewDraft,
}: {
  outcome: Outcome | null
  phase: Phase
  merged: { sku: string }[]
  onNewDraft: () => void
}) {
  if (!outcome) {
    if (phase === "unknown")
      return (
        <Callout tone="warn" icon={<Unplug />} title="Ответ на подтверждение не получен">
          <p>Страница обновилась, пока запрос был в пути. Нажмите «Повторить подтверждение» — ключ тот же, второго резерва не будет.</p>
        </Callout>
      )
    return null
  }
  const at = <span className="font-normal text-muted-foreground"> · {time(outcome.at)}</span>
  switch (outcome.kind) {
    case "created":
      return (
        <Callout tone="good" icon={<CircleCheck className="text-success-ink" />} title={<>Заказ {outcome.order.number} подтверждён — в резерве{at}</>}>
          <p>ID {outcome.order.id}. Все позиции зарезервированы одной операцией.</p>
        </Callout>
      )
    case "replayed":
      return (
        <Callout tone="info" icon={<Repeat className="text-primary" />} title={<>Уже подтверждён — тот же заказ {outcome.order.number}{at}</>}>
          <p>
            Сервер узнал ключ и вернул прежний заказ (ID {outcome.order.id}). Склад не менялся
            {outcome.replay?.stockSame === true && " — проверено: остатки до и после повтора совпадают"}.
          </p>
        </Callout>
      )
    case "deficit": {
      const lacking = new Set(outcome.deficits.map((d) => d.sku))
      const fine = merged.filter((m) => !lacking.has(m.sku)).map((m) => m.sku)
      return (
        <Callout tone="bad" icon={<CircleAlert className="text-destructive" />} title={<>Не хватает товара — ничего не зарезервировано{at}</>}>
          <DeficitTable deficits={outcome.deficits} />
          {fine.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {fine.join(", ")} — хватает, но тоже не зарезервирован: заказ подтверждается только целиком.
            </p>
          )}
        </Callout>
      )
    }
    case "key_conflict":
      return (
        <Callout tone="warn" icon={<KeyRound />} title={<>Конфликт ключа{at}</>}>
          <p>{outcome.message || "Этот ключ уже использован заказом с другим составом."} Второй заказ не создан.</p>
          <div className="flex flex-wrap gap-2">
            {outcome.orderId != null && (
              <Button asChild size="sm" variant="outline">
                <a href={href("orders", { focus: outcome.orderId })}>Открыть заказ</a>
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={onNewDraft}>
              Новый черновик с новым ключом
            </Button>
          </div>
        </Callout>
      )
    case "validation":
      return (
        <Callout tone="bad" icon={<CircleAlert className="text-destructive" />} title={<>Сервер не принял ввод — исправьте отмеченные поля{at}</>} />
      )
    case "lost":
      return (
        <Callout tone="warn" icon={<Unplug />} title={<>{outcome.simulated ? "Ответ потерян (проверка)" : "Ответ не получен"}{at}</>}>
          <p>
            {outcome.simulated
              ? "Запрос дошёл до сервера, но ответ мы выбросили — как при обрыве связи."
              : outcome.message + "."}{" "}
            Заказ мог быть создан. Нажмите «Повторить подтверждение»: ключ тот же, второго резерва не будет.
          </p>
        </Callout>
      )
    case "error":
      return (
        <Callout tone="bad" icon={<CircleAlert className="text-destructive" />} title={<>Заказ не подтверждён{at}</>}>
          <p>{outcome.message}</p>
        </Callout>
      )
  }
}

function ConfirmedOrder({ order }: { order: Order }) {
  return (
    <div className="space-y-2 rounded-lg border bg-background/60 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-base font-bold">{order.number}</div>
        <StatusChip status={order.status} label={order.status_label} />
      </div>
      <ul className="space-y-1 text-sm">
        {order.lines.map((l) => (
          <li key={l.sku} className="flex justify-between gap-2">
            <span className="min-w-0 truncate">
              <span className="font-semibold">{l.sku}</span> {l.name} × {int(l.ordered)}
            </span>
            <span className="num shrink-0">{money(l.sum)}</span>
          </li>
        ))}
      </ul>
      <div className="flex justify-between border-t pt-2 text-sm font-semibold">
        <span>Итого</span>
        <span className="num">{money(order.total)}</span>
      </div>
    </div>
  )
}

// ── Экран ─────────────────────────────────────────────────────────────────────────────────────────

export function NewOrderPage() {
  const { manager } = useManager()
  const products = useProducts()
  const orders = useOrders()
  const list = useMemo(() => products.data ?? [], [products.data])
  const qc = useQueryClient()
  const changed = useStockChanged()

  const [draft, setDraft] = useStoredState<DraftState>(DRAFT_KEY, () => newDraft())
  const [sending, setSending] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const sendingRef = useRef(false)

  // Первый черновик создан до загрузки товаров — подставляем первый товар в пустую строку
  useEffect(() => {
    if (list.length && draft.phase === "editing" && draft.rows.length === 1 && !draft.rows[0].sku && !draft.sent) {
      setDraft((d) => ({ ...d, rows: [{ ...d.rows[0], sku: list[0].sku }] }))
    }
  }, [list, draft.phase, draft.rows, draft.sent, setDraft])

  // «Чистый склад» в любой вкладке: заказы удалены — черновик начинается заново с новым ключом
  useEffect(
    () =>
      onReset(() => {
        setDraft(draftAfterReset)
      }),
    [setDraft],
  )

  const analysis = useMemo(() => analyzeDraft(draft.rows, list), [draft.rows, list])
  const clientErrors = useMemo(() => validateDraft(draft.rows), [draft.rows])
  const locked = draft.phase === "done" || sending

  const fieldError = (name: string) => (showErrors ? clientErrors[name] : undefined) ?? draft.serverFields[name]

  const updateRow = (i: number, next: DraftRow) =>
    setDraft((d) => {
      const rows = d.rows.slice()
      rows[i] = next
      // правка поля снимает ошибку сервера именно этого поля
      const serverFields = Object.fromEntries(Object.entries(d.serverFields).filter(([k]) => !k.startsWith(`lines.${i}`)))
      return { ...d, rows, serverFields }
    })

  const removeRow = (i: number) =>
    setDraft((d) => ({ ...d, rows: d.rows.filter((_, j) => j !== i), serverFields: {} }))

  const addRow = () => {
    const used = new Set(draft.rows.map((r) => r.sku))
    const next = list.find((p) => !used.has(p.sku)) ?? list[0]
    setDraft((d) => ({ ...d, rows: [...d.rows, newRow(next?.sku ?? "")], serverFields: {} }))
  }

  const startNewDraft = () => {
    setShowErrors(false)
    setDraft(newDraft(list))
  }

  async function confirm({ simulateLoss = false }: { simulateLoss?: boolean } = {}) {
    if (sendingRef.current) return
    if (Object.keys(clientErrors).length > 0) {
      setShowErrors(true)
      toast.error("Исправьте отмеченные поля — заказ не отправлен")
      return
    }
    const lines = linesPayload(draft.rows)
    const key = draft.key
    sendingRef.current = true
    setSending(true)
    // «Отправлено, ответа ещё нет» записываем ДО запроса: если страница обновится, повтор пойдёт с тем же ключом
    setDraft((d) => ({ ...d, phase: "unknown", sent: lines, outcome: null, serverFields: {} }))
    let outcome: ConfirmOutcome
    try {
      outcome = await api.confirmOrder({ lines, key, session: manager })
    } finally {
      sendingRef.current = false
      setSending(false)
    }
    const at = new Date().toISOString()
    changed()

    if (simulateLoss) {
      setDraft((d) => ({ ...d, phase: "unknown", outcome: { kind: "lost", message: "", simulated: true, at } }))
      toast.warning("Ответ «потерян»: повторите подтверждение — ключ тот же")
      return
    }

    switch (outcome.kind) {
      case "created":
      case "replayed":
        setDraft((d) => ({ ...d, phase: "done", order: outcome.order, outcome: { ...outcome, at }, serverFields: {} }))
        if (outcome.kind === "created") toast.success(`Заказ ${outcome.order.number} в резерве`)
        else toast.info(`Уже подтверждён — тот же заказ ${outcome.order.number}`)
        break
      case "validation":
        setShowErrors(true)
        setDraft((d) => ({ ...d, phase: "editing", outcome: { ...outcome, at }, serverFields: outcome.fields }))
        toast.error("Сервер не принял ввод — исправьте отмеченные поля")
        break
      case "lost":
        setDraft((d) => ({ ...d, phase: "unknown", outcome: { ...outcome, at } }))
        toast.warning("Ответ не получен — повторите подтверждение, ключ тот же")
        break
      default:
        setDraft((d) => ({ ...d, phase: "editing", outcome: { ...outcome, at } }))
        if (outcome.kind === "deficit") toast.error("Не хватает товара — ничего не зарезервировано")
        else if (outcome.kind === "key_conflict") toast.warning("Ключ уже использован заказом с другим составом")
        else toast.error(outcome.message)
    }
  }

  /** Для показа жюри: тот же ключ и тот же состав ещё раз — сервер должен вернуть прежний заказ. */
  async function replaySame() {
    if (sendingRef.current || !draft.sent || !draft.order) return
    sendingRef.current = true
    setSending(true)
    const before = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
    let outcome: ConfirmOutcome
    try {
      outcome = await api.confirmOrder({ lines: draft.sent, key: draft.key, session: manager })
    } finally {
      sendingRef.current = false
      setSending(false)
    }
    const after = stockSnapshot(await qc.fetchQuery({ queryKey: qk.products, queryFn: api.getProducts, staleTime: 0 }))
    changed()
    const at = new Date().toISOString()
    if (outcome.kind === "replayed" || outcome.kind === "created") {
      const sameId = outcome.order.id === draft.order.id
      const stockSame = before === after
      setDraft((d) => ({ ...d, outcome: { ...outcome, kind: "replayed", at, replay: { sameId, stockSame } } }))
      if (sameId && stockSame) toast.success(`Повтор с тем же ключом: тот же заказ ${outcome.order.number}, склад не изменился`)
      else toast.error("Повтор изменил данные — проверьте журнал")
    } else {
      setDraft((d) => ({ ...d, outcome: { ...outcome, at } }))
      toast.error("Повтор не прошёл")
    }
  }

  /** Для показа жюри: тот же ключ, но другой состав — сервер должен ответить конфликтом. */
  const editWithSameKey = () => setDraft((d) => ({ ...d, phase: "editing", outcome: null }))

  const confirmLabel = sending ? "Отправляем…" : draft.phase === "unknown" ? "Повторить подтверждение" : "Подтвердить заказ"

  return (
    <div className="space-y-5">
      <PageHeader
        title="Новый заказ"
        description="Одинаковые товары склеиваются до проверки наличия. Подтверждение резервирует все позиции разом или не резервирует ничего."
      />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Section
          title="Позиции"
          hint={draft.phase === "done" ? "Заказ подтверждён — состав зафиксирован" : "Количество — целое число больше 0"}
          actions={
            <Button size="sm" variant="outline" onClick={addRow} disabled={locked || list.length === 0}>
              <Plus />
              Добавить
            </Button>
          }
        >
          {draft.rows.length === 0 ? (
            <div className="space-y-3 py-2">
              <p className={cn("text-sm", fieldError("lines") ? "font-medium text-destructive" : "text-muted-foreground")}>
                {fieldError("lines") ?? "В черновике пока нет позиций."}
              </p>
              <Button size="sm" onClick={addRow} disabled={locked || list.length === 0}>
                <Plus />
                Добавить товар
              </Button>
            </div>
          ) : (
            <ul className="divide-y">
              {draft.rows.map((row, i) => (
                <RowEditor
                  key={row.id}
                  index={i}
                  row={row}
                  view={analysis.rows[i]}
                  products={list}
                  locked={locked}
                  confirmed={draft.phase === "done"}
                  pending={draft.phase === "unknown"}
                  skuError={fieldError(`lines.${i}.sku`) ?? draft.serverFields[`lines.${i}`]}
                  qtyError={fieldError(`lines.${i}.qty`) ?? (showErrors || draft.rows[i].qty.trim() !== "" ? analysis.rows[i].error ?? undefined : undefined)}
                  onChange={(next) => updateRow(i, next)}
                  onRemove={() => removeRow(i)}
                />
              ))}
            </ul>
          )}
        </Section>

        <div className="space-y-4 lg:sticky lg:top-8">
          <Section
            title="Заказ"
            actions={<ManagerTag session={manager} className="text-sm" />}
            bodyClassName="space-y-4"
          >
            {analysis.merged.length > 0 ? (
              <ul className="space-y-1.5 text-sm">
                {analysis.merged.map((m) => (
                  <li key={m.sku} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0">
                      <span className="font-semibold">{m.sku}</span> × {int(m.qty)}
                      {m.rows.length > 1 && <span className="text-xs text-muted-foreground"> · склеено из {m.rows.length} строк</span>}
                      {m.short > 0 && draft.phase === "editing" && <span className="block text-xs font-medium text-destructive">не хватает {int(m.short)} из {int(m.qty)}</span>}
                    </span>
                    <span className="num shrink-0">{money(m.price * m.qty)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Добавьте товары — здесь появится состав и сумма.</p>
            )}

            <div className="flex items-baseline justify-between border-t pt-3">
              <span className="text-sm text-muted-foreground">Сумма заказа</span>
              <span className="num text-2xl font-bold tracking-tight">{money(analysis.total)}</span>
            </div>
            {analysis.usesLastValid && (
              <p className="-mt-2 text-xs text-muted-foreground">Сумма по последнему верному вводу — исправьте отмеченное поле.</p>
            )}

            {draft.phase !== "done" ? (
              <div className="space-y-2">
                <Button className="h-11 w-full text-base" onClick={() => confirm()} disabled={sending || draft.rows.length === 0}>
                  {sending ? <Loader2 className="animate-spin" /> : draft.phase === "unknown" ? <Repeat /> : <Send />}
                  {confirmLabel}
                </Button>
                {analysis.hasShortage && !sending && draft.phase === "editing" && (
                  <p className="text-xs text-muted-foreground">
                    По текущим остаткам не хватает — сервер проверит все позиции разом и ничего не зарезервирует.
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {draft.order && <ConfirmedOrder order={orders.data?.find((o) => o.id === draft.order?.id) ?? draft.order} />}
                <Button className="h-11 w-full text-base" onClick={startNewDraft}>
                  <Plus />
                  Новый заказ
                </Button>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={replaySame} disabled={sending}>
                    {sending ? <Loader2 className="animate-spin" /> : <Repeat />}
                    Повторить запрос
                  </Button>
                  <Button asChild variant="outline">
                    <a href={href("orders", { focus: draft.order?.id })}>К заказу</a>
                  </Button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t pt-3 text-xs text-muted-foreground">
              <div className="flex flex-wrap items-center gap-1.5">
                <KeyRound className="size-3.5" />
                Ключ черновика <KeyText value={draft.key} className="text-[11px]" />
              </div>
              <p>Один ключ на черновик: повтор с ним не создаст второй заказ.</p>
              {draft.phase !== "done" ? (
                <button
                  type="button"
                  className="font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"
                  disabled={sending}
                  onClick={() => confirm({ simulateLoss: true })}
                >
                  Проверка: отправить и «потерять» ответ
                </button>
              ) : (
                <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={editWithSameKey}>
                  Проверка: изменить состав и отправить с тем же ключом
                </button>
              )}
            </div>
          </Section>

          <div aria-live="polite">
            <OutcomeView outcome={draft.outcome} phase={draft.phase} merged={analysis.merged} onNewDraft={startNewDraft} />
          </div>
        </div>
      </div>
    </div>
  )
}
