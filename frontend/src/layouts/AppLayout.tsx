// Каркас — как в AsiaPan: боковая панель слева, контент от неё на всю ширину (p-6 md:p-8),
// на телефоне — верхняя строка с меню, колокольчиком и переключателем менеджера.

import { Menu, WifiOff } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"

import AppSidebar, { Logo, ManagerSwitch, ThemeToggle } from "@/components/shared/AppSidebar"
import CommandPalette from "@/components/shared/CommandPalette"
import NotificationBell from "@/components/shared/NotificationBell"
import { Button } from "@/components/ui/button"
import { useProducts } from "@/lib/queries"
import type { Route } from "@/lib/router"

function ServerStatus() {
  const products = useProducts()
  if (!products.isError) return null
  return (
    <div role="status" className="flex items-center gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm">
      <WifiOff className="size-4 shrink-0 text-destructive" />
      <span>Сервер не отвечает — на экране последние полученные данные. Проверьте, что бэкенд запущен.</span>
    </div>
  )
}

export default function AppLayout({ route, children }: { route: Route; children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)

  // Ctrl K / ⌘K — по коду клавиши, работает и в русской раскладке
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  // Новый экран — с начала страницы
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [route])

  return (
    <div className="flex min-h-dvh bg-background">
      <AppSidebar route={route} mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} onOpenPalette={() => setPaletteOpen(true)} />

      <div className="flex h-dvh min-w-0 flex-1 flex-col overflow-hidden">
        <header
          className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border bg-card/85 px-3 shadow-sm backdrop-blur-xl md:hidden"
          style={{ paddingTop: "env(safe-area-inset-top)" }}
        >
          <Button variant="ghost" size="icon" onClick={() => setMobileOpen(true)} aria-label="Открыть меню">
            <Menu className="size-5" />
          </Button>
          <Logo className="size-8 rounded-lg text-sm" />
          <span className="hidden truncate text-sm font-bold min-[420px]:inline">Резерв+</span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <ManagerSwitch compact onDark={false} />
            <NotificationBell tone="plain" />
            <ThemeToggle onDark={false} />
          </div>
        </header>

        <ServerStatus />

        <main ref={mainRef} className="flex-1 overflow-y-auto">
          <div className="w-full max-w-screen-2xl p-4 sm:p-6 md:p-8">{children}</div>
        </main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}
