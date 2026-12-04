// Эксперимент A/B/C: 4 последовательности × 3 расписания = 12 прогонов на режим.
// Сводка по режимам, разбор одного сбоя в B (лента чтений и записей) и все строки результата.

import { CircleCheck, CircleX, Download, RefreshCw, Terminal } from "lucide-react"
import { useMemo, useState } from "react"

import { ArenaLog } from "@/components/app/ArenaLog"
import { PageHeader, Section } from "@/components/app/bits"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { ApiError } from "@/lib/api"
import { downloadCsv, stamp } from "@/lib/csv"
import { int } from "@/lib/format"
import { useExperiment } from "@/lib/queries"
import type { ExperimentRow } from "@/lib/types"
import { cn } from "@/lib/utils"

const MODE_TEXT: Record<string, string> = {
  A: "Проверка по физическому остатку",
  B: "Доступное, но чтение и запись раздельно",
  C: "Целостная запись + ключ повтора",
}

const ORDER_TEXT: Record<string, string> = { xy: "X перед Y", yx: "Y перед X", together: "общий сигнал" }

function Verdict({ ok }: { ok: boolean }) {
  return ok ? (
    <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-success-ink">
      <CircleCheck className="size-4" />
      верно
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-destructive">
      <CircleX className="size-4" />
      сбой
    </span>
  )
}

function State({ label, text }: { label: string; text: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="font-mono text-[11px] leading-snug break-words">{text}</div>
    </div>
  )
}

function RowCard({ r }: { r: ExperimentRow }) {
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
        <span className="min-w-0">
          <b>{r.mode}</b> · {r.scenario} {r.scenario_name} · {r.order_label || ORDER_TEXT[r.order] || r.order}
        </span>
        <Verdict ok={r.correct} />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <State label="Ожидаемо (допустимые последовательные порядки)" text={r.expected} />
        <State label="Фактически" text={r.actual} />
      </div>
      <div className="num flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          дефицит <b className={cn("text-foreground", r.deficit > 0 && "text-destructive")}>{int(r.deficit)}</b>
        </span>
        <span>
          повторные списания <b className={cn("text-foreground", r.duplicates > 0 && "text-destructive")}>{int(r.duplicates)}</b>
        </span>
        <span>{r.time_ms} мс</span>
        {r.responses && (
          <span className="min-w-0 break-words">
            ответы: {Object.entries(r.responses).map(([k, v]) => `${k} ${v.join(", ")}`).join(" · ")}
          </span>
        )}
      </div>
    </li>
  )
}

export function ExperimentPage() {
  const exp = useExperiment()
  const [mode, setMode] = useState<string>("all")
  const [onlyFails, setOnlyFails] = useState(false)

  const rows = useMemo(
    () => (exp.data?.rows ?? []).filter((r) => (mode === "all" || r.mode === mode) && (!onlyFails || !r.correct)),
    [exp.data, mode, onlyFails],
  )
  const failure = exp.data?.failure_B

  const notRun = exp.error instanceof ApiError && exp.error.status === 404

  return (
    <div className="space-y-5">
      <PageHeader
        title="Эксперимент A/B/C"
        description="Выдержит ли склад повторные запросы из двух сеансов? Четыре последовательности, три расписания, перед каждым прогоном — исходный склад. Итог режима C сверяется с эталоном: допустимыми последовательными порядками."
        actions={
          <Button variant="outline" onClick={() => void exp.refetch()} disabled={exp.isFetching}>
            <RefreshCw className={cn(exp.isFetching && "animate-spin")} />
            Обновить
          </Button>
        }
      />

      {exp.isPending ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40 rounded-xl" />
          ))}
        </div>
      ) : notRun || !exp.data ? (
        <Section>
          <p className="text-sm">
            {notRun ? "Эксперимент ещё не запускали." : `Результаты не загрузились: ${exp.error instanceof Error ? exp.error.message : "ошибка"}.`}
          </p>
        </Section>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {exp.data.summary.map((s) => {
              const all = s.correct === s.runs
              return (
                <section
                  key={s.mode}
                  className={cn(
                    "space-y-3 rounded-xl border bg-card p-4 shadow-sm",
                    all ? "border-success/45" : "border-destructive/35",
                  )}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-2xl font-extrabold">{s.mode}</h2>
                    <span className="text-right text-xs text-muted-foreground">{MODE_TEXT[s.mode] ?? ""}</span>
                  </div>
                  <div>
                    <div className="num text-4xl leading-none font-bold tracking-tight">
                      {int(s.correct)}
                      <span className="text-xl font-semibold text-muted-foreground"> из {int(s.runs)}</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">корректных прогонов</div>
                  </div>
                  <div aria-hidden className="flex gap-[3px]">
                    {Array.from({ length: s.runs }, (_, i) => (
                      <span key={i} className={cn("h-2 flex-1 rounded-full", i < s.correct ? "bg-success" : "bg-unit-oversold/70")} />
                    ))}
                  </div>
                  <dl className="num grid grid-cols-3 gap-2 border-t pt-3 text-xs">
                    <div>
                      <dt className="text-muted-foreground">макс. дефицит</dt>
                      <dd className={cn("text-base font-semibold", s.max_deficit > 0 && "text-destructive")}>{int(s.max_deficit)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">повторные списания</dt>
                      <dd className={cn("text-base font-semibold", s.duplicates > 0 && "text-destructive")}>{int(s.duplicates)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">время</dt>
                      <dd className="text-base font-semibold">{s.time_ms} мс</dd>
                    </div>
                  </dl>
                </section>
              )
            })}
          </div>

          {failure && (
            <Section
              title={`Сбой в режиме B: ${failure.scenario}, ${ORDER_TEXT[failure.order] ?? failure.order}`}
              hint="Оба сеанса прочитали один и тот же остаток, затем оба записали резерв. На защите — этот же сбой в B и результат C"
            >
              <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <div className="space-y-3">
                  <State label="Ожидаемо" text={failure.expected} />
                  <State label="Фактически в B" text={failure.actual} />
                  <p className="text-xs text-muted-foreground">
                    Склад записан как «товар на складе/в резерве/доступно». Доступно меньше нуля — двойная продажа.
                  </p>
                </div>
                <ArenaLog log={failure.log} />
              </div>
            </Section>
          )}

          <Section
            title="Все прогоны"
            hint={`${rows.length} из ${exp.data.rows.length}`}
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {["all", "A", "B", "C"].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    aria-pressed={mode === m}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-xs font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                      mode === m ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m === "all" ? "Все режимы" : m}
                  </button>
                ))}
                <Button
                  size="xs"
                  variant="outline"
                  disabled={rows.length === 0}
                  onClick={() =>
                    downloadCsv(
                      `эксперимент_${stamp()}.csv`,
                      ["сценарий", "название", "режим", "порядок", "ожидаемо", "фактически", "корректно", "дефицит", "повторные списания", "время, мс", "ответы"],
                      rows.map((r) => [
                        r.scenario, r.scenario_name, r.mode, r.order_label || r.order, r.expected, r.actual, r.correct, r.deficit, r.duplicates, r.time_ms,
                        r.responses ? Object.entries(r.responses).map(([k, v]) => `${k} ${v.join(", ")}`).join(" | ") : "",
                      ]),
                    )
                  }
                >
                  <Download />
                  CSV
                </Button>
                <button
                  type="button"
                  onClick={() => setOnlyFails((v) => !v)}
                  aria-pressed={onlyFails}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    onlyFails ? "border-destructive bg-destructive text-white" : "bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  Только сбои
                </button>
              </div>
            }
            bodyClassName="p-0"
          >
            <ul className="divide-y">
              {rows.map((r, i) => (
                <RowCard key={`${r.mode}-${r.scenario}-${r.order}-${i}`} r={r} />
              ))}
            </ul>
          </Section>

          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <Terminal className="mt-0.5 size-3.5 shrink-0" />
            Пересчёт: <code className="font-mono">cd backend && python manage.py experiment</code> — затем «Обновить».
          </p>
        </>
      )}
    </div>
  )
}
