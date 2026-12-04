// Боковая панель — по образцу AsiaPan: знак и колокольчик, поиск (Ctrl K), разделы со свёрткой,
// внизу — кто работает в этой вкладке, тема и выход. На телефоне — та же панель в выезжающем листе.

import { ChevronRight, LogOut, Moon, Search, Sun, UserRound } from "lucide-react"
import { useState, type ReactNode } from "react"

import NotificationBell from "@/components/shared/NotificationBell"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useAuth } from "@/lib/authContext"
import { MANAGERS, useManager } from "@/lib/manager"
import { NAV_GROUPS, type NavGroup, type NavItem } from "@/lib/nav"
import { useOrders } from "@/lib/queries"
import { href, type Route } from "@/lib/router"
import { readStored, writeStored } from "@/lib/storage"
import { useTheme } from "@/lib/theme"
import { cn } from "@/lib/utils"

const MENU_KEY = "reserve:menu-open"
export const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent)

export function Logo({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-[15px] font-extrabold text-primary-foreground shadow-sm",
        className,
      )}
    >
      Р+
    </span>
  )
}

function CountBadge({ n }: { n: number }) {
  return (
    <span className="-mt-1.5 ml-0.5 inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-warning px-1 text-[10px] leading-none font-bold text-warning-foreground">
      {n > 99 ? "99+" : n}
    </span>
  )
}

function Label({ text, n }: { text: string; n?: number }) {
  return (
    <span className="flex min-w-0 flex-1 items-start">
      <span className="truncate">{text}</span>
      {n ? <CountBadge n={n} /> : null}
    </span>
  )
}

function MenuSection({
  group,
  open,
  hasActive,
  badge,
  onToggle,
  children,
}: {
  group: NavGroup
  open: boolean
  hasActive: boolean
  badge: number
  onToggle: () => void
  children: ReactNode
}) {
  const Icon = group.icon
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={cn(
          "flex h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          hasActive && !open
            ? "bg-sidebar-primary font-semibold text-sidebar-primary-foreground"
            : hasActive
              ? "font-semibold text-sidebar-foreground hover:bg-sidebar-accent"
              : "font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
        )}
      >
        <Icon className={cn("size-[18px] shrink-0", hasActive ? "text-warning" : "text-sidebar-muted")} />
        <Label text={group.title} n={badge} />
        <ChevronRight className={cn("size-4 shrink-0 text-sidebar-muted transition-transform duration-200", open && "rotate-90")} />
      </button>
      <div className={cn("grid transition-[grid-template-rows] duration-200 ease-out", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden" inert={!open}>
          <div className="ml-[19px] flex flex-col gap-0.5 border-l border-sidebar-border py-1 pl-2">{children}</div>
        </div>
      </div>
    </div>
  )
}

function SubLink({ item, active, badge, onNavigate }: { item: NavItem; active: boolean; badge?: number; onNavigate?: () => void }) {
  return (
    <a
      href={href(item.route)}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-9 items-center gap-2 rounded-md pr-2 pl-3 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        active
          ? "bg-sidebar-primary font-semibold text-sidebar-primary-foreground"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground",
      )}
    >
      {active && <span className="absolute top-1/2 -left-[9px] h-4 w-0.5 -translate-y-1/2 rounded-full bg-warning" />}
      <item.icon className={cn("size-4 shrink-0", active ? "text-sidebar-primary-foreground" : "text-sidebar-muted")} />
      <Label text={item.label} n={badge} />
    </a>
  )
}

export function ManagerSwitch({ compact = false, onDark = true }: { compact?: boolean; onDark?: boolean }) {
  const { manager, setManager } = useManager()
  return (
    <div
      role="radiogroup"
      aria-label="Кто работает в этой вкладке"
      className={cn(
        "flex gap-0.5 rounded-lg p-0.5",
        compact ? "" : "flex-col",
        onDark ? "bg-sidebar-accent/70" : "border bg-muted",
      )}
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
              "inline-flex min-w-0 flex-1 items-center gap-2 rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-2",
              onDark ? "focus-visible:ring-sidebar-ring" : "focus-visible:ring-ring/50",
              compact ? "justify-center" : "justify-start",
              active
                ? onDark
                  ? "bg-sidebar text-sidebar-foreground shadow-sm ring-1 ring-sidebar-border"
                  : "bg-card text-foreground shadow-sm"
                : onDark
                  ? "text-sidebar-muted hover:text-sidebar-foreground"
                  : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", i === 0 ? "bg-manager-1" : "bg-manager-2")} />
            <span className={cn(!compact && "truncate")}>{compact ? `М${i + 1}` : m}</span>
            {!compact && active && <span className="ml-auto text-[11px] font-normal text-sidebar-muted">эта вкладка</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ThemeToggle({ onDark = true, className }: { onDark?: boolean; className?: string }) {
  const { theme, toggle } = useTheme()
  const dark = theme === "dark"
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? "Светлая тема" : "Тёмная тема"}
      title={dark ? "Светлая тема" : "Тёмная тема"}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-2",
        onDark
          ? "text-sidebar-muted hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-sidebar-ring"
          : "text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring/50",
        className,
      )}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}

function SidebarContent({
  route,
  onNavigate,
  onOpenPalette,
  inSheet = false,
}: {
  route: Route
  onNavigate?: () => void
  onOpenPalette: () => void
  /** В выезжающем листе на телефоне: колокольчик уже есть в верхней строке, а справа — кнопка закрытия листа */
  inSheet?: boolean
}) {
  const [openState, setOpenState] = useState<Record<string, boolean>>(() => readStored(MENU_KEY, {}, "local"))
  const orders = useOrders()
  const active = (orders.data ?? []).filter((o) => o.status === "reserved" || o.status === "partially_issued").length
  const { theme } = useTheme()
  const { username, logout } = useAuth()

  const toggleGroup = (key: string, isOpen: boolean) =>
    setOpenState((prev) => {
      const next = { ...prev, [key]: !isOpen }
      writeStored(MENU_KEY, next, "local")
      return next
    })

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className={cn("flex items-center gap-3 px-4 pt-5 pb-3", inSheet && "pr-12")}>
        <Logo />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="text-[15px] font-bold tracking-tight">Резерв+</div>
          <div className="truncate text-[11px] text-sidebar-muted">резерв товара под заказы</div>
        </div>
        {!inSheet && <NotificationBell />}
      </div>

      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNavigate?.()
            onOpenPalette()
          }}
          className="flex h-9 w-full items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/60 px-2.5 text-left text-sm text-sidebar-muted transition-colors outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <Search className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate">Экран, заказ, товар</span>
          <kbd className="shrink-0 rounded border border-sidebar-border bg-sidebar px-1.5 font-sans text-[10px] leading-4 font-medium">
            {IS_MAC ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
      </div>

      <nav aria-label="Разделы" className="flex-1 overflow-y-auto px-3 pb-3">
        <div className="flex flex-col gap-0.5">
          {NAV_GROUPS.map((group) => {
            const key = group.title
            const hasActive = group.items.some((i) => i.route === route)
            const open = openState[key] ?? true
            const badge = open ? 0 : group.items.some((i) => i.route === "orders") ? active : 0
            return (
              <MenuSection key={key} group={group} open={open} hasActive={hasActive} badge={badge} onToggle={() => toggleGroup(key, open)}>
                {group.items.map((item) => (
                  <SubLink
                    key={item.route}
                    item={item}
                    active={item.route === route}
                    badge={item.route === "orders" ? active : undefined}
                    onNavigate={onNavigate}
                  />
                ))}
              </MenuSection>
            )
          })}
        </div>
      </nav>

      <div className="space-y-2 border-t border-sidebar-border p-3">
        <div className="px-1 text-[11px] text-sidebar-muted">Кто работает в этой вкладке</div>
        <ManagerSwitch />
        <div className="flex items-center justify-between gap-2 px-1 pt-1">
          <span className="text-[11px] text-sidebar-muted">{theme === "dark" ? "Тёмная тема" : "Светлая тема"}</span>
          <ThemeToggle />
        </div>
        {username && (
          <div className="flex items-center gap-2 border-t border-sidebar-border px-1 pt-2">
            <UserRound className="size-4 shrink-0 text-sidebar-muted" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[13px]" title={`Вход: ${username}`}>
              <span className="sr-only">Вход: </span>
              {username}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] text-sidebar-muted transition-colors outline-none hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <LogOut className="size-4" aria-hidden />
              Выйти
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function AppSidebar({
  route,
  mobileOpen,
  onMobileClose,
  onOpenPalette,
}: {
  route: Route
  mobileOpen: boolean
  onMobileClose: () => void
  onOpenPalette: () => void
}) {
  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-sidebar-border md:flex">
        <SidebarContent route={route} onOpenPalette={onOpenPalette} />
      </aside>

      <Sheet open={mobileOpen} onOpenChange={(open) => !open && onMobileClose()}>
        <SheetContent
          side="left"
          className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-muted [&>button]:hover:text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">Меню</SheetTitle>
          <SheetDescription className="sr-only">Разделы «Резерв+»</SheetDescription>
          <SidebarContent route={route} onNavigate={onMobileClose} onOpenPalette={onOpenPalette} inSheet />
        </SheetContent>
      </Sheet>
    </>
  )
}
