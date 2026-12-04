// Лента событий гонки двух сеансов: X слева, Y справа, время сверху вниз.
// Видно, кто что прочитал и записал и где второй сеанс увидел устаревший остаток.

import type { ArenaEvent } from "@/lib/types"
import { cn } from "@/lib/utils"

function describe(e: ArenaEvent): string {
  switch (e.event) {
    case "start":
      return "старт"
    case "read":
      return `прочитал ${e.sku} = ${e.value}`
    case "pause":
      return e.detail ? `пауза — ${e.detail}` : "пауза"
    case "lock":
      return "взял блокировку склада"
    case "write":
      return `записал ${e.sku}: ${e.detail ?? ""}${e.value != null ? ` → ${e.value}` : ""}`.replace(":  →", ": →")
    case "commit":
      return `зафиксировал${e.order ? ` заказ ${e.order}` : ""}`
    case "reject":
      return `отказ${e.detail ? `: ${e.detail}` : ""}`
    case "replay":
      return `узнал ключ${e.order ? ` — заказ ${e.order}` : ""}${e.detail ? `, ${e.detail}` : ""}`
    default:
      return [e.event, e.sku, e.value, e.detail, e.order].filter((x) => x != null && x !== "").join(" ")
  }
}

const TONE: Record<string, string> = {
  read: "border-unit-available/50",
  write: "border-unit-reserved/70 bg-unit-reserved/10",
  commit: "border-success/50 bg-success/8 font-semibold",
  reject: "border-destructive/50 bg-destructive/8 font-semibold",
  pause: "border-dashed",
  replay: "border-primary/40 bg-primary/6",
}

export function ArenaLog({ log, className }: { log: ArenaEvent[]; className?: string }) {
  if (!log.length) return <p className="text-sm text-muted-foreground">Событий нет.</p>
  return (
    <div className={cn("min-w-0", className)}>
      <div className="grid grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)] gap-x-2 border-b pb-1.5 text-xs text-muted-foreground">
        <span>мс</span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-manager-1" />X · Менеджер 1
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-manager-2" />Y · Менеджер 2
        </span>
      </div>
      <ol className="space-y-1 pt-1.5">
        {log.map((e, i) => {
          const cell = (
            <span className={cn("block rounded-md border px-2 py-1 text-xs leading-snug break-words", TONE[e.event] ?? "")}>{describe(e)}</span>
          )
          const isY = e.session === "Y" || e.session.endsWith("2")
          return (
            <li key={i} className="grid grid-cols-[3.25rem_minmax(0,1fr)_minmax(0,1fr)] items-start gap-x-2">
              <span className="num pt-1 text-[11px] text-muted-foreground">{e.t_ms.toFixed(1)}</span>
              {isY ? <span /> : cell}
              {isY ? cell : <span />}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
