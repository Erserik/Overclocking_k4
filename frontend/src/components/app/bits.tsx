// Мелкие общие части экранов: заголовок страницы, карточка-секция, метка менеджера, статус заказа.

import type { ReactNode } from "react"

import { managerIndex } from "@/lib/manager"
import type { OrderStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1.5">
        <h1 className="text-[1.65rem] leading-none font-bold tracking-tight">{title}</h1>
        {description && <p className="max-w-[70ch] text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Section({
  title,
  hint,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  hint?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border bg-card text-card-foreground shadow-sm", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] leading-tight font-semibold">{title}</h2>}
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn("p-4", bodyClassName)}>{children}</div>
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

const STATUS: Record<OrderStatus, { dot: string; chip: string }> = {
  reserved: { dot: "bg-unit-reserved", chip: "bg-unit-reserved/12 text-foreground" },
  partially_issued: { dot: "bg-unit-available", chip: "bg-unit-available/12 text-foreground" },
  issued: { dot: "bg-success", chip: "bg-success/12 text-foreground" },
  cancelled: { dot: "bg-muted-foreground/60", chip: "bg-muted text-muted-foreground" },
}

export function StatusChip({ status, label }: { status: OrderStatus; label: string }) {
  const s = STATUS[status] ?? STATUS.cancelled
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", s.chip)}>
      <span aria-hidden className={cn("size-1.5 rounded-full", s.dot)} />
      {label}
    </span>
  )
}

/** Число с подписью — для карточек на телефоне и сводок. */
export function Figure({ label, value, tone }: { label: string; value: ReactNode; tone?: "bad" | "good" }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("num text-lg leading-tight font-semibold", tone === "bad" && "text-destructive", tone === "good" && "text-success")}>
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
