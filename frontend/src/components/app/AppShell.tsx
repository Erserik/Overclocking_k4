// Каркас: боковая панель на широком экране, верхняя строка + нижнее меню на телефоне.
// Переключатель менеджера виден всегда: в двух вкладках работают два разных менеджера.

import { ClipboardList, FilePlus2, FlaskConical, History, Moon, Sun, Swords, Warehouse, WifiOff, type LucideIcon } from "lucide-react"
import type { ReactNode } from "react"

import { MANAGERS, useManager } from "@/lib/manager"
import { useOrders, useProducts } from "@/lib/queries"
import { href, type Route } from "@/lib/router"
import { useTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

const NAV: { route: Route; label: string; short: string; icon: LucideIcon }[] = [
  { route: "stock", label: "Склад", short: "Склад", icon: Warehouse },
  { route: "order", label: "Новый заказ", short: "Заказ", icon: FilePlus2 },
  { route: "orders", label: "Заказы", short: "Заказы", icon: ClipboardList },
  { route: "journal", label: "Журнал", short: "Журнал", icon: History },
  { route: "arena", label: "Арена двух менеджеров", short: "Арена", icon: Swords },
  { route: "experiment", label: "Эксперимент A/B/C", short: "A/B/C", icon: FlaskConical },
]

function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("grid size-9 shrink-0 place-items-center rounded-lg bg-primary text-[15px] font-extrabold text-primary-foreground", className)}
    >
      Р+
    </span>
  )
}

function ManagerSwitch({ compact = false, stacked = false }: { compact?: boolean; stacked?: boolean }) {
  const { manager, setManager } = useManager()
  return (
    <div
      role="radiogroup"
      aria-label="Кто работает в этой вкладке"
      className={cn("flex rounded-lg border bg-card p-0.5 shadow-sm", stacked && "flex-col")}
    >
      {MANAGERS.map((m, i) => {
        const active = m === manager
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={m}
            onClick={() => setManager(m)}
            className={cn(
              "inline-flex flex-1 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              stacked ? "justify-start" : "justify-center",
              active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span aria-hidden className={cn("size-2 rounded-full", i === 0 ? "bg-manager-1" : "bg-manager-2")} />
            {compact ? `М${i + 1}` : m}
            {stacked && active && <span className="ml-auto text-xs font-normal text-muted-foreground">эта вкладка</span>}
          </button>
        )
      })}
    </div>
  )
}

function ThemeButton() {
  const { theme, toggle } = useTheme()
  const dark = theme === "dark"
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Светлая тема" : "Тёмная тема"}
      title={dark ? "Светлая тема" : "Тёмная тема"}
      className="grid size-9 shrink-0 place-items-center rounded-md border bg-card text-muted-foreground shadow-sm outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}

function ServerStatus() {
  const products = useProducts()
  if (!products.isError) return null
  return (
    <div role="status" className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm">
      <WifiOff className="size-4 shrink-0 text-destructive" />
      <span>
        Сервер не отвечает — на экране последние полученные данные. Проверьте, что бэкенд запущен на 127.0.0.1:8010.
      </span>
    </div>
  )
}

function useActiveOrders() {
  const orders = useOrders()
  return (orders.data ?? []).filter((o) => o.status === "reserved" || o.status === "partially_issued").length
}

export function AppShell({ route, children }: { route: Route; children: ReactNode }) {
  const active = useActiveOrders()

  return (
    <div className="flex min-h-dvh">
      {/* Широкий экран: боковая панель */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 border-r bg-card/70 px-4 py-5 backdrop-blur-xl lg:flex">
        <a href={href("stock")} className="flex items-center gap-3 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <Logo />
          <div className="leading-tight">
            <div className="text-base font-bold">Резерв+</div>
            <div className="text-xs text-muted-foreground">резерв товара под заказы</div>
          </div>
        </a>

        <nav aria-label="Разделы" className="flex flex-col gap-1">
          {NAV.map((item) => {
            const current = item.route === route
            return (
              <a
                key={item.route}
                href={href(item.route)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  current ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.route === "orders" && active > 0 && (
                  <span
                    className={cn(
                      "num rounded-full px-1.5 text-xs font-semibold",
                      current ? "bg-primary-foreground/20" : "bg-unit-reserved/15 text-foreground",
                    )}
                  >
                    {active}
                  </span>
                )}
              </a>
            )
          })}
        </nav>

        <div className="mt-auto space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">Кто работает в этой вкладке</div>
            <ManagerSwitch stacked />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Вторая вкладка — второй менеджер</span>
            <ThemeButton />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Телефон и планшет: верхняя строка */}
        <header className="sticky top-0 z-30 flex items-center gap-2 border-b bg-card/85 px-3 py-2 backdrop-blur-xl lg:hidden">
          <a href={href("stock")} className="flex min-w-0 items-center gap-2 rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <Logo className="size-8 text-sm" />
            <span className="truncate text-base font-bold">Резерв+</span>
          </a>
          <div className="ml-auto flex items-center gap-2">
            <ManagerSwitch compact />
            <ThemeButton />
          </div>
        </header>

        <ServerStatus />

        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 px-3 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">{children}</main>

        {/* Телефон и планшет: нижнее меню */}
        <nav
          aria-label="Разделы"
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-6 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
        >
          {NAV.map((item) => {
            const current = item.route === route
            return (
              <a
                key={item.route}
                href={href(item.route)}
                aria-current={current ? "page" : undefined}
                aria-label={item.label}
                className={cn(
                  "relative flex min-w-0 flex-col items-center gap-0.5 px-0.5 pt-2 pb-1.5 text-[11px] font-medium outline-none focus-visible:bg-muted",
                  current ? "text-primary" : "text-muted-foreground",
                )}
              >
                <item.icon className="size-5" />
                <span className="max-w-full truncate">{item.short}</span>
                {item.route === "orders" && active > 0 && (
                  <span className="num absolute top-1 right-[calc(50%-1.1rem)] rounded-full bg-unit-reserved px-1 text-[10px] leading-4 font-semibold text-white">
                    {active}
                  </span>
                )}
              </a>
            )
          })}
        </nav>
      </div>
    </div>
  )
}
