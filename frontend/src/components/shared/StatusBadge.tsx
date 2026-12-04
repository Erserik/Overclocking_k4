// Бейдж статуса заказа — вид из UI-кита AsiaPan (точка + подпись), цвета «Резерв+»:
// В резерве — золото, Частично выдан — синий, Выдан — зелёный, Отменён — серый.

import type { OrderStatus } from "@/lib/types"
import { cn } from "@/lib/utils"

const META: Record<OrderStatus, { label: string; dot: string; chip: string }> = {
  reserved: { label: "В резерве", dot: "bg-status-reserved", chip: "bg-status-reserved/18 text-warning-ink" },
  partially_issued: { label: "Частично выдан", dot: "bg-status-partial", chip: "bg-status-partial/12 text-status-partial" },
  issued: { label: "Выдан", dot: "bg-status-issued", chip: "bg-status-issued/15 text-success-ink" },
  cancelled: { label: "Отменён", dot: "bg-status-cancelled", chip: "bg-muted text-muted-foreground" },
}

export function statusMeta(status: string) {
  return META[status as OrderStatus] ?? { label: status, dot: "bg-muted-foreground", chip: "bg-muted text-muted-foreground" }
}

export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  const meta = statusMeta(status)
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap", meta.chip, className)}>
      <span className={cn("size-1.5 shrink-0 rounded-full", meta.dot)} />
      {label ?? meta.label}
    </span>
  )
}
