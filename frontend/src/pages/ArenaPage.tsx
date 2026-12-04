// Арена: два менеджера одновременно берут последний товар. Сервер запускает оба сеанса в выбранном
// режиме (A, B или C) и порядке, возвращает итог, остатки и ленту «кто что прочитал и записал».
// «Потерять ответ» повторяет подтверждение победителя с тем же ключом: в режиме C вернётся тот же ID.

import { CircleAlert, CircleCheck, CircleX, Loader2, Play, Plus, Repeat, ShieldCheck, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { ArenaLog } from "@/components/app/ArenaLog"
import { KeyText, PageHeader, Section } from "@/components/app/bits"
import { UnitBar, UnitLegend } from "@/components/app/UnitBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import * as api from "@/lib/api"
import { ApiError } from "@/lib/api"
import { checkQty } from "@/lib/draft"
import { int, shortKey, time } from "@/lib/format"
import { useProducts, useStockChanged } from "@/lib/queries"
import { useStoredState } from "@/lib/storage"
import type { ArenaMode, ArenaOrder, ArenaRaceResponse, ArenaReplayResponse, ArenaResult, LineInput, StockRow } from "@/lib/types"
import { cn } from "@/lib/utils"
import { uuid } from "@/lib/uuid"

type EditLine = { id: string; sku: string; qty: string }

type ArenaState = {
  mode: ArenaMode
  order: ArenaOrder
  reset: boolean
  x: EditLine[]
  y: EditLine[]
  race: (ArenaRaceResponse & { at: string; sent: { x: LineInput[]; y: LineInput[] } }) | null
  replays: (ArenaReplayResponse & { at: string; session: string; key: string; originalId: number | null; stockSame: boolean })[]
}

const DEFAULT_X: EditLine[] = [
  { id: "x1", sku: "N1", qty: "4" },
  { id: "x2", sku: "P1", qty: "1" },
]
const DEFAULT_Y: EditLine[] = [
  { id: "y1", sku: "N1", qty: "3" },
  { id: "y2", sku: "F1", qty: "1" },
]

const MODES: { key: ArenaMode; title: string; text: string }[] = [
  { key: "A", title: "A", text: "проверка по физическому остатку" },
  { key: "B", title: "B", text: "доступное, но чтение и запись раздельно, с паузой" },
  { key: "C", title: "C", text: "заказ целиком одной транзакцией + ключ повтора — так работает приложение" },
]

const ORDERS: { key: ArenaOrder; label: string }[] = [
  { key: "xy", label: "X раньше Y" },
  { key: "yx", label: "Y раньше X" },
  { key: "together", label: "Общий сигнал" },
]

const ERROR_TEXT: Record<string, string> = {
  deficit: "отказ: не хватает товара",
  key_conflict: "конфликт ключа",
  validation: "ошибка ввода",
}

function snapshot(rows: StockRow[]) {
  return JSON.stringify(rows.map((p) => [p.sku, p.on_hand, p.reserved]).sort())
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { key: T; label: string }[]
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col rounded-lg border bg-muted/50 p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "rounded-md px-2 py-1.5 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            value === o.key ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function LinesEditor({
  who,
  session,
  lines,
  errors,
  onChange,
}: {
  who: "x" | "y"
  session: string
  lines: EditLine[]
  errors: Record<string, string>
  onChange: (lines: EditLine[]) => void
}) {
  const products = useProducts()
  const list = products.data ?? []
  const set = (i: number, patch: Partial<EditLine>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <Section
      title={
        <span className="inline-flex items-center gap-2">
          <span aria-hidden className={cn("size-2.5 rounded-full", who === "x" ? "bg-manager-1" : "bg-manager-2")} />
          {session} · заказ {who.toUpperCase()}
        </span>
      }
      actions={
        <Button size="sm" variant="outline" onClick={() => onChange([...lines, { id: uuid(), sku: list[0]?.sku ?? "N1", qty: "1" }])}>
          <Plus />
          Строка
        </Button>
      }
    >
      <ul className="space-y-2">
        {lines.map((l, i) => {
          const qtyErr = errors[`${who}.lines.${i}.qty`] ?? (!checkQty(l.qty).ok ? "Целое число больше 0" : undefined)
          return (
            <li key={l.id} className="space-y-1">
              <div className="grid grid-cols-[minmax(0,1fr)_4.5rem_auto] gap-2">
                <Select value={l.sku} onValueChange={(sku) => set(i, { sku })}>
                  <SelectTrigger aria-label={`Товар ${who.toUpperCase()}, строка ${i + 1}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {list.map((p) => (
                      <SelectItem key={p.sku} value={p.sku}>
                        {p.sku} · {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  inputMode="numeric"
                  aria-label={`Количество ${who.toUpperCase()}, строка ${i + 1}`}
                  aria-invalid={qtyErr ? true : undefined}
                  value={l.qty}
                  onChange={(e) => set(i, { qty: e.target.value })}
                  className="num text-right"
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Удалить строку ${i + 1}`}
                  onClick={() => onChange(lines.filter((_, j) => j !== i))}
                  disabled={lines.length === 1}
                >
                  <Trash2 />
                </Button>
              </div>
              {qtyErr && <p className="text-xs font-medium text-destructive">{qtyErr}</p>}
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

function ResultCard({
  r,
  busy,
  onLose,
}: {
  r: ArenaResult
  busy: boolean
  onLose: () => void
}) {
  const isX = r.session === "X"
  return (
    <div className={cn("space-y-2 rounded-xl border p-4", r.ok ? "border-success/40 bg-success/6" : "border-border bg-card")}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-sm font-semibold">
          <span aria-hidden className={cn("size-2.5 rounded-full", isX ? "bg-manager-1" : "bg-manager-2")} />
          {r.manager ?? (isX ? "Менеджер 1" : "Менеджер 2")} · {r.session}
        </span>
        {r.ok ? (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-success-ink">
            <CircleCheck className="size-4" />
            прошёл
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground">
            <CircleX className="size-4" />
            не прошёл
          </span>
        )}
      </div>
      <p className="text-sm">
        {r.ok ? (
          <>
            Заказ <b>{r.order_number ?? `#${r.order_id}`}</b> (ID {r.order_id}) в резерве
          </>
        ) : (
          <>{ERROR_TEXT[r.error ?? ""] ?? r.error ?? "ошибка"} — резерва не оставил</>
        )}
      </p>
      {r.lines && <p className="text-xs text-muted-foreground">{r.lines.map((l) => `${l.qty} × ${l.sku}`).join(" + ")}</p>}
      {r.key && (
        <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          ключ <KeyText value={r.key} className="text-[11px]" />
        </p>
      )}
      {r.ok && r.key && (
        <Button size="sm" variant="outline" onClick={onLose} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Repeat />}
          Потерять ответ и повторить
        </Button>
      )}
    </div>
  )
}

function StockAfter({ rows }: { rows: StockRow[] }) {
  return (
    <ul className="divide-y">
      {rows.map((p) => (
        <li key={p.sku} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
          <span className="num min-w-0 text-sm">
            <b>{p.sku}</b> · на складе {int(p.on_hand)} · в резерве {int(p.reserved)} · доступно{" "}
            <b className={cn(p.available < 0 && "text-destructive")}>{int(p.available)}</b>
          </span>
          <UnitBar size="sm" onHand={p.on_hand} reserved={p.reserved} />
        </li>
      ))}
    </ul>
  )
}

export function ArenaPage() {
  const changed = useStockChanged()
  const [s, setS] = useStoredState<ArenaState>("reserve:arena", () => ({
    mode: "C",
    order: "together",
    reset: true,
    x: DEFAULT_X,
    y: DEFAULT_Y,
    race: null,
    replays: [],
  }))
  const [running, setRunning] = useState(false)
  const [replaying, setReplaying] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const toLines = (ls: EditLine[]) => ls.map((l) => ({ sku: l.sku, qty: Number(l.qty.trim()) }))
  const invalid = [...s.x, ...s.y].some((l) => !checkQty(l.qty).ok)

  async function start() {
    if (running || invalid) return
    setRunning(true)
    setFieldErrors({})
    const sent = { x: toLines(s.x), y: toLines(s.y) }
    try {
      const race = await api.arenaRace({ mode: s.mode, order: s.order, x: { lines: sent.x }, y: { lines: sent.y }, reset: s.reset })
      setS((st) => ({ ...st, race: { ...race, at: new Date().toISOString(), sent }, replays: [] }))
      changed(s.reset ? "reset" : "changed")
      const ok = race.results.filter((r) => r.ok).length
      if (race.oversold.length) toast.error(`Двойная продажа: прошли оба заказа, ${race.oversold.map((o) => `${o.sku} −${o.short}`).join(", ")}`)
      else if (ok === 1) toast.success("Успешен ровно один заказ — склад не перепродан")
      else toast.info(`Прошло заказов: ${ok}`)
    } catch (e) {
      if (e instanceof ApiError && e.body?.error === "validation") {
        setFieldErrors((e.body.fields as Record<string, string>) ?? {})
        toast.error("Сервер не принял состав — исправьте отмеченные поля")
      } else toast.error(`Гонка не запущена: ${e instanceof Error ? e.message : "ошибка"}`)
    } finally {
      setRunning(false)
    }
  }

  async function loseAndReplay(r: ArenaResult) {
    if (!s.race || !r.key || replaying) return
    setReplaying(r.session)
    const before = s.replays.at(-1)?.products ?? s.race.products
    try {
      const lines = r.lines ?? (r.session === "X" ? s.race.sent.x : s.race.sent.y)
      const rep = await api.arenaReplay({ mode: s.race.mode, key: r.key, lines, session: `повтор ${r.session}` })
      const stockSame = snapshot(before) === snapshot(rep.products)
      setS((st) => ({
        ...st,
        replays: [...st.replays, { ...rep, at: new Date().toISOString(), session: r.session, key: r.key!, originalId: r.order_id, stockSame }],
      }))
      changed()
      if (rep.result.order_id === r.order_id && stockSame) toast.success(`Повтор с тем же ключом: тот же ID ${r.order_id}, склад не изменился`)
      else toast.error(`Повтор создал новый заказ (ID ${rep.result.order_id}) — повторное списание`)
    } catch (e) {
      toast.error(`Повтор не выполнен: ${e instanceof Error ? e.message : "ошибка"}`)
    } finally {
      setReplaying(null)
    }
  }

  const race = s.race
  const okCount = race?.results.filter((r) => r.ok).length ?? 0

  return (
    <div className="space-y-5">
      <PageHeader
        title="Арена двух менеджеров"
        description="Один склад, два сеанса, заказы почти одновременно. Сервер разыгрывает гонку в выбранном режиме и показывает, кто что прочитал и записал."
      />

      <div className="grid gap-4 md:grid-cols-2">
        <LinesEditor who="x" session="Менеджер 1" lines={s.x} errors={fieldErrors} onChange={(x) => setS((st) => ({ ...st, x }))} />
        <LinesEditor who="y" session="Менеджер 2" lines={s.y} errors={fieldErrors} onChange={(y) => setS((st) => ({ ...st, y }))} />
      </div>

      <Section title="Условия гонки">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-end">
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">Режим</div>
            <Segmented label="Режим" value={s.mode} options={MODES.map((m) => ({ key: m.key, label: m.title }))} onChange={(mode) => setS((st) => ({ ...st, mode }))} />
            <p className="min-h-8 text-xs text-muted-foreground">
              {s.mode}: {MODES.find((m) => m.key === s.mode)?.text}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">Порядок</div>
            <Segmented label="Порядок" value={s.order} options={ORDERS} onChange={(order) => setS((st) => ({ ...st, order }))} />
            <label className="flex min-h-8 items-center gap-2 text-xs text-muted-foreground">
              <Switch size="sm" checked={s.reset} onCheckedChange={(reset) => setS((st) => ({ ...st, reset }))} />
              Перед стартом — чистый склад (заказы и журнал удаляются)
            </label>
          </div>
          <Button className="h-11 px-8 text-base" onClick={start} disabled={running || invalid}>
            {running ? <Loader2 className="animate-spin" /> : <Play />}
            Старт!
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
          <span className="text-xs text-muted-foreground">Составы из испытания:</span>
          <button
            type="button"
            className="text-xs font-medium text-primary underline-offset-4 hover:underline"
            onClick={() => setS((st) => ({ ...st, x: DEFAULT_X, y: DEFAULT_Y }))}
          >
            X = 4×N1 + 1×P1, Y = 3×N1 + 1×F1
          </button>
        </div>
      </Section>

      {race && (
        <div className="space-y-4" aria-live="polite">
          {race.oversold.length > 0 ? (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive bg-destructive/12 p-4">
              <CircleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
              <div className="space-y-1">
                <p className="font-bold">Двойная продажа</p>
                <p className="text-sm">
                  Обещано больше, чем есть на складе:{" "}
                  {race.oversold.map((o) => `${o.sku} — на ${int(o.short)} шт.`).join(", ")}. Режим {race.mode} пропустил оба заказа.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success/8 p-4">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success-ink" />
              <p className="text-sm">
                <b>{okCount === 1 ? "Успешен ровно один заказ." : `Прошло заказов: ${okCount}.`}</b> Резерв не больше остатка, отклонённый заказ не оставил
                резерва. Режим {race.mode}, {ORDERS.find((o) => o.key === race.order)?.label.toLowerCase()}, {time(race.at)}.
              </p>
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            {race.results.map((r) => (
              <ResultCard key={r.session} r={r} busy={replaying === r.session} onLose={() => void loseAndReplay(r)} />
            ))}
          </div>

          {s.replays.length > 0 && (
            <Section title="Потерянный ответ: повтор с тем же ключом">
              <ul className="space-y-2">
                {s.replays.map((rep, i) => {
                  const same = rep.result.order_id === rep.originalId
                  return (
                    <li
                      key={i}
                      className={cn(
                        "flex flex-wrap items-start gap-2 rounded-lg border p-3 text-sm",
                        same && rep.stockSame ? "border-success/40 bg-success/6" : "border-destructive/40 bg-destructive/8",
                      )}
                    >
                      {same && rep.stockSame ? <CircleCheck className="mt-0.5 size-4 text-success-ink" /> : <CircleAlert className="mt-0.5 size-4 text-destructive" />}
                      <span className="min-w-0 flex-1">
                        {rep.session}, ключ <KeyText value={shortKey(rep.key, 16)} className="text-[11px]" />: был ID {rep.originalId}, повтор вернул ID{" "}
                        <b>{rep.result.order_id ?? "—"}</b>
                        {rep.result.replayed ? " (сервер узнал ключ)" : ""}. {same ? "ID тот же" : "ID другой — создан второй заказ"},{" "}
                        {rep.stockSame ? "склад не изменился." : "склад изменился — повторное списание."}
                        <span className="text-muted-foreground"> {time(rep.at)}</span>
                      </span>
                    </li>
                  )
                })}
              </ul>
            </Section>
          )}

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Section title="Склад после гонки" hint="Физические остатки прежние: резерв не списывает товар">
              <StockAfter rows={s.replays.at(-1)?.products ?? race.products} />
              <UnitLegend className="mt-3" withOversold={race.oversold.length > 0} />
            </Section>
            <Section title="Кто что прочитал и записал" hint="Время от старта, мс. Пауза в B — оба сеанса успевают прочитать один остаток">
              <ArenaLog log={race.log} />
            </Section>
          </div>
        </div>
      )}
    </div>
  )
}
