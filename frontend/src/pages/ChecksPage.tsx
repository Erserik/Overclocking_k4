// Проверки жюри: семь контрольных прогонов из задания одной кнопкой. Каждая строка — «ожидалось / получилось»
// с ✓ или ✗; прогон идёт через тот же API, что и рабочее место. Результаты хранятся во вкладке до следующего прогона.

import { CircleAlert, CircleCheck, CircleDashed, CircleX, ListChecks, Loader2, Play, ShieldCheck } from "lucide-react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import { PageHeader } from "@/components/app/bits"
import { SeedChangedNote } from "@/components/app/SeedEditor"
import ConfirmDialog from "@/components/shared/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { time } from "@/lib/format"
import { CHECKS, runCheck, type CheckDef, type StepState } from "@/lib/juryChecks"
import { useStockChanged } from "@/lib/queries"
import { useStoredState } from "@/lib/storage"
import { cn } from "@/lib/utils"

function StatusIcon({ status }: { status: StepState["status"] }) {
  switch (status) {
    case "running":
      return <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" aria-label="идёт" />
    case "passed":
      return <CircleCheck className="size-5 shrink-0 text-success-ink" aria-label="пройдено" />
    case "failed":
      return <CircleX className="size-5 shrink-0 text-destructive" aria-label="не пройдено" />
    case "error":
      return <CircleAlert className="size-5 shrink-0 text-destructive" aria-label="ошибка" />
    default:
      return <CircleDashed className="size-5 shrink-0 text-muted-foreground/60" aria-label="не запускали" />
  }
}

function Step({
  def,
  state,
  busy,
  onRun,
}: {
  def: CheckDef
  state: StepState | undefined
  busy: boolean
  onRun: () => void
}) {
  const st = state?.status ?? "idle"
  return (
    <section
      className={cn(
        "min-w-0 overflow-hidden rounded-xl border bg-card shadow-sm",
        st === "passed" && "border-success/45",
        (st === "failed" || st === "error") && "border-destructive/50",
      )}
    >
      <header className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-5 py-4 sm:flex">
        <StatusIcon status={st} />
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="text-[15px] leading-snug font-semibold">
            <span className="num text-muted-foreground">{def.id}.</span> {def.title}
          </h2>
          <p className="max-w-[90ch] text-sm text-muted-foreground">Из задания: {def.task}</p>
        </div>
        <div className="col-span-2 flex items-center justify-between gap-3 pl-8 sm:justify-end sm:pl-0">
          {state?.ms != null && st !== "running" && (
            <span className="num text-xs text-muted-foreground">
              {(state.ms / 1000).toFixed(2)} с · {state.at ? time(state.at) : ""}
            </span>
          )}
          <Button size="sm" variant="outline" onClick={onRun} disabled={busy}>
            {st === "running" ? <Loader2 className="animate-spin" /> : <Play />}
            Прогнать
          </Button>
        </div>
      </header>

      {state && state.rows.length > 0 && (
        <div className="border-t">
          <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_1.75rem] gap-x-4 border-b bg-muted/40 px-5 py-2 text-xs text-muted-foreground md:grid">
            <span>Проверка</span>
            <span>Ожидалось</span>
            <span>Получилось</span>
            <span className="sr-only">Итог</span>
          </div>
          <ul className="divide-y">
            {state.rows.map((r, i) => (
              <li
                key={i}
                className={cn(
                  "grid gap-x-4 gap-y-1 px-5 py-2.5 text-sm md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_1.75rem] md:items-baseline",
                  !r.ok && "bg-destructive/6",
                )}
              >
                <span className="flex min-w-0 items-start gap-2">
                  <span className="md:hidden">{r.ok ? <CircleCheck className="mt-0.5 size-4 text-success-ink" /> : <CircleX className="mt-0.5 size-4 text-destructive" />}</span>
                  <span className="min-w-0">{r.label}</span>
                </span>
                <span className="num min-w-0 break-words pl-6 md:pl-0">
                  <span className="text-xs text-muted-foreground md:hidden">ожидалось </span>
                  {r.expected}
                </span>
                <span className={cn("num min-w-0 break-words pl-6 md:pl-0", r.ok ? "" : "font-semibold text-destructive")}>
                  <span className="text-xs font-normal text-muted-foreground md:hidden">получилось </span>
                  {r.actual}
                </span>
                <span className="hidden md:block">
                  {r.ok ? <CircleCheck className="size-4 text-success-ink" aria-label="совпало" /> : <CircleX className="size-4 text-destructive" aria-label="не совпало" />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {state?.error && (
        <p className="border-t bg-destructive/6 px-5 py-2.5 text-sm text-destructive">Прогон прерван: {state.error}</p>
      )}
    </section>
  )
}

export function ChecksPage() {
  const changed = useStockChanged()
  const [results, setResults] = useStoredState<Record<number, StepState>>("reserve:checks", () => ({}))
  const [running, setRunning] = useState(false)
  const [ask, setAsk] = useState<number[] | null>(null)
  const busy = useRef(false)

  async function run(ids: number[]) {
    if (busy.current) return
    busy.current = true
    setRunning(true)
    let passed = 0
    try {
      for (const id of ids) {
        const def = CHECKS.find((c) => c.id === id)
        if (!def) continue
        setResults((r) => ({ ...r, [id]: { status: "running", rows: [] } }))
        const res = await runCheck(def)
        if (res.status === "passed") passed += 1
        setResults((r) => ({ ...r, [id]: res }))
        // Другие вкладки: склад сброшен — черновики и ключи операций устарели
        changed(def.resets ? "reset" : "changed")
      }
    } finally {
      busy.current = false
      setRunning(false)
    }
    if (ids.length > 1) {
      if (passed === ids.length) toast.success(`${passed} из ${ids.length} проверок пройдено`)
      else toast.error(`Пройдено ${passed} из ${ids.length} — смотрите строки с ✗`)
    }
  }

  const request = (ids: number[]) => {
    const resets = ids.some((id) => CHECKS.find((c) => c.id === id)?.resets)
    if (resets) setAsk(ids)
    else void run(ids)
  }

  const done = CHECKS.filter((c) => results[c.id] && results[c.id].status !== "running" && results[c.id].status !== "idle")
  const passedCount = done.filter((c) => results[c.id].status === "passed").length
  const allDone = done.length === CHECKS.length
  const allPassed = allDone && passedCount === CHECKS.length
  const totalMs = done.reduce((n, c) => n + (results[c.id].ms ?? 0), 0)
  const failed = done.filter((c) => results[c.id].status !== "passed")

  return (
    <div className="space-y-5">
      <PageHeader
        title="Проверки жюри"
        description="Контрольные прогоны из задания одной кнопкой: экран выполняет каждую строку через тот же API, что и рабочее место, и сравнивает ожидаемое с полученным. Перед каждым прогоном склад очищается."
        actions={
          <Button onClick={() => request(CHECKS.map((c) => c.id))} disabled={running}>
            {running ? <Loader2 className="animate-spin" /> : <ListChecks />}
            Прогнать всё
          </Button>
        }
      />

      <SeedChangedNote forChecks />

      {done.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            "flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border p-4",
            allPassed ? "border-success/45 bg-success/8" : failed.length ? "border-destructive/50 bg-destructive/8" : "border-border bg-card",
          )}
        >
          {allPassed ? <ShieldCheck className="size-6 shrink-0 text-success-ink" /> : failed.length ? <CircleX className="size-6 shrink-0 text-destructive" /> : <ListChecks className="size-6 shrink-0 text-muted-foreground" />}
          <div className="min-w-0 flex-1">
            <p className="text-lg leading-tight font-bold">
              {passedCount} из {CHECKS.length} проверок пройдено
            </p>
            <p className="text-sm text-muted-foreground">
              {allPassed
                ? `Все строки совпали с заданием. Время прогонов — ${(totalMs / 1000).toFixed(1)} с.`
                : failed.length
                  ? `Не совпало: ${failed.map((c) => c.id).join(", ")}. Красным — что получилось вместо ожидаемого.`
                  : `Прогнано ${done.length} из ${CHECKS.length}.`}
            </p>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {CHECKS.map((def) => (
          <Step key={def.id} def={def} state={results[def.id]} busy={running} onRun={() => request([def.id])} />
        ))}
      </div>

      <ConfirmDialog
        open={ask != null}
        onOpenChange={(v) => !v && setAsk(null)}
        icon={ListChecks}
        destructive={false}
        title={ask && ask.length > 1 ? "Прогнать все проверки?" : `Прогнать проверку ${ask?.[0] ?? ""}?`}
        description="Склад будет очищен перед каждым прогоном: остатки станут исходными, заказы и журнал удалятся у обоих менеджеров. После проверок на складе останется состояние последнего прогона."
        confirmLabel="Прогнать"
        cancelLabel="Не сейчас"
        onConfirm={() => {
          const ids = ask ?? []
          setAsk(null)
          void run(ids)
        }}
      />
    </div>
  )
}
