// Мелкие общие части экранов: заголовок страницы, карточка-секция, метка менеджера, статус заказа.

import type { ReactNode } from "react"

import { StatusBadge } from "@/components/shared/StatusBadge"
import { managerIndex } from "@/lib/manager"
import type { OrderStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        <h1 className="text-[1.7rem] leading-none font-bold tracking-tight text-foreground">{title}</h1>
        {description != null && <p className="max-w-[80ch] text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions != null && <div className="ml-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>
  )
}

/** Карточка-секция в стиле UI-кита AsiaPan (SectionCard): заголовок мелкими капителями, под ним пояснение.
 *  flush — тело без отступов, шапка отдельной полосой: для таблиц и списков во всю ширину. */
export function Section({
  title,
  hint,
  actions,
  children,
  className,
  bodyClassName,
  flush,
}: {
  title?: ReactNode
  hint?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
  flush?: boolean
}) {
  const isFlush = flush ?? /(^|\s)p-0(\s|$)/.test(bodyClassName ?? "")
  return (
    <section
      className={cn(
        "min-w-0 rounded-xl border border-border bg-card text-card-foreground shadow-sm",
        isFlush ? "overflow-hidden" : "p-5",
        className,
      )}
    >
      {(title || actions) && (
        <div
          className={cn(
            "flex flex-wrap items-center justify-between gap-x-4 gap-y-2",
            isFlush ? "border-b border-border px-5 py-3.5" : "mb-4",
          )}
        >
          <div className="min-w-0">
            {title && <h2 className="text-[13px] leading-tight font-semibold tracking-wider text-muted-foreground uppercase">{title}</h2>}
            {hint && <p className="mt-0.5 text-xs text-muted-foreground/80">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

export function ManagerDot({ session, className }: { session: string | null | undefined; className?: string }) {
  const i = managerIndex(session)
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", i === 1 ? "bg-manager-1" : i === 2 ? "bg-manager-2" : "bg-muted-foreground/50", className)}
    />
  )
}

export function ManagerTag({ session, className }: { session: string | null | undefined; className?: string }) {
  if (!session) return <span className={cn("text-muted-foreground", className)}>—</span>
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap", className)}>
      <ManagerDot session={session} />
      {session}
    </span>
  )
}

export function StatusChip({ status, label }: { status: OrderStatus; label: string }) {
  return <StatusBadge status={status} label={label} />
}

/** Число с подписью — для карточек на телефоне и сводок. */
export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("num text-lg leading-tight font-semibold", tone === "bad" && "text-destructive", tone === "good" && "text-success-ink")}>
        {value}
      </div>
    </div>
  )
}

export function KeyText({ value, className }: { value: string; className?: string }) {
  return (
    <code className={cn("rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] break-all text-foreground", className)}>{value || "—"}</code>
  )
}
