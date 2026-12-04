// Полоса единиц товара: каждая штука — клетка. Выдано (штриховка) · в резерве · доступно · обещано сверх
// наличия. Количества на учебном складе маленькие (5, 3, 2), поэтому видно каждую единицу; больше 24 —
// пропорциональные отрезки. Подпись для экранных чтецов и подсказка при наведении — у каждой части.

import { cn } from "@/lib/utils"

export type UnitParts = { issued?: number; onHand: number; reserved: number }

const PARTS = [
  { key: "issued", label: "выдано", cls: "bg-unit-issued unit-hatch" },
  { key: "reserved", label: "в резерве", cls: "bg-unit-reserved unit-hatch-45" },
  { key: "available", label: "доступно", cls: "bg-unit-available" },
  { key: "oversold", label: "обещано сверх наличия", cls: "bg-unit-oversold unit-pulse" },
] as const

export function splitUnits({ issued = 0, onHand, reserved }: UnitParts) {
  return {
    issued: Math.max(0, issued),
    reserved: Math.max(0, Math.min(reserved, onHand)),
    available: Math.max(0, onHand - Math.max(reserved, 0)),
    oversold: Math.max(0, reserved - Math.max(onHand, 0)),
  }
}

export function unitsLabel(p: UnitParts) {
  const s = splitUnits(p)
  return PARTS.filter((x) => s[x.key] > 0)
    .map((x) => `${x.label} ${s[x.key]}`)
    .join(", ") || "пусто"
}

export function UnitBar({ size = "md", className, ...p }: UnitParts & { size?: "sm" | "md"; className?: string }) {
  const s = splitUnits(p)
  const total = s.issued + s.reserved + s.available + s.oversold
  const label = unitsLabel(p)

  if (total === 0) {
    return <div role="img" aria-label="пусто" className={cn("h-2 w-16 rounded-full bg-muted", className)} />
  }

  if (total <= 24) {
    const cell = size === "sm" ? "size-2.5 rounded-[3px]" : "size-4 rounded-[4px]"
    return (
      <div role="img" aria-label={label} title={label} className={cn("flex flex-wrap gap-[3px]", className)}>
        {PARTS.flatMap((part) =>
          Array.from({ length: s[part.key] }, (_, i) => (
            <span key={`${part.key}-${i}`} aria-hidden className={cn(cell, part.cls)} />
          )),
        )}
      </div>
    )
  }

  return (
    <div role="img" aria-label={label} title={label} className={cn("flex h-2.5 w-full min-w-24 gap-[2px]", className)}>
      {PARTS.filter((part) => s[part.key] > 0).map((part) => (
        <span key={part.key} aria-hidden style={{ flexGrow: s[part.key] }} className={cn("h-full rounded-full", part.cls)} />
      ))}
    </div>
  )
}

export function UnitLegend({ className, withOversold = false }: { className?: string; withOversold?: boolean }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground", className)}>
      {PARTS.filter((p) => withOversold || p.key !== "oversold").map((p) => (
        <li key={p.key} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn("size-3 rounded-[3px]", p.cls.replace(" unit-pulse", ""))} />
          {p.label}
        </li>
      ))}
    </ul>
  )
}
