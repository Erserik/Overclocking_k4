// Палитра Ctrl K / ⌘K: переход по экранам, поиск заказа по номеру, история товара, быстрые действия.

import { ArrowLeftRight, ClipboardList, History, LogOut, Moon, Sun } from "lucide-react"

import { StatusBadge } from "@/components/shared/StatusBadge"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command"
import { useAuth } from "@/lib/authContext"
import { money } from "@/lib/format"
import { MANAGERS, useManager } from "@/lib/manager"
import { NAV_ITEMS } from "@/lib/nav"
import { useOrders, useProducts } from "@/lib/queries"
import { href } from "@/lib/router"
import { useTheme } from "@/lib/theme"

export default function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const orders = useOrders()
  const products = useProducts()
  const { manager, setManager } = useManager()
  const { theme, toggle } = useTheme()
  const { username, logout } = useAuth()
  const other = MANAGERS.find((m) => m !== manager)!

  const go = (h: string) => {
    onOpenChange(false)
    window.location.hash = h.slice(1)
  }
  const run = (fn: () => void) => {
    onOpenChange(false)
    fn()
  }

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Быстрый переход" description="Экраны, заказы по номеру, история товара">
      <CommandInput placeholder="Экран, номер заказа (З-0001 или 1) или товар…" />
      <CommandList>
        <CommandEmpty>Ничего не нашлось</CommandEmpty>
        <CommandGroup heading="Экраны">
          {NAV_ITEMS.map((item) => (
            <CommandItem key={item.route} value={`экран ${item.label}`} keywords={[item.short, item.hint]} onSelect={() => go(href(item.route))}>
              <item.icon />
              <span>{item.label}</span>
              <span className="ml-auto text-xs text-muted-foreground">{item.hint}</span>
            </CommandItem>
          ))}
        </CommandGroup>
        {(orders.data?.length ?? 0) > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Заказы">
              {(orders.data ?? []).slice(0, 50).map((o) => (
                <CommandItem
                  key={o.id}
                  value={`заказ ${o.number} ${o.id}`}
                  keywords={[o.number.replace("З", "3"), o.number.replace("З", "Z"), String(o.id), o.status_label, o.session]}
                  onSelect={() => go(href("orders", { focus: o.id }))}
                >
                  <ClipboardList />
                  <span className="font-semibold">{o.number}</span>
                  <StatusBadge status={o.status} label={o.status_label} className="py-0.5" />
                  <span className="ml-auto text-xs text-muted-foreground">
                    {o.session} · {money(o.total)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        {(products.data?.length ?? 0) > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="История товара">
              {(products.data ?? []).map((p) => (
                <CommandItem
                  key={p.sku}
                  value={`история ${p.sku} ${p.name}`}
                  keywords={["жизнь товара", "журнал"]}
                  onSelect={() => go(href("journal", { tab: "life", sku: p.sku }))}
                >
                  <History />
                  <span className="font-semibold">{p.sku}</span>
                  <span>{p.name}</span>
                  <span className="ml-auto text-xs text-muted-foreground">
                    доступно {p.available} из {p.on_hand}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
        <CommandSeparator />
        <CommandGroup heading="Действия">
          <CommandItem value={`переключиться ${other}`} keywords={["менеджер", "сеанс"]} onSelect={() => run(() => setManager(other))}>
            <ArrowLeftRight />
            Работать как «{other}» в этой вкладке
          </CommandItem>
          <CommandItem value="тема оформления" keywords={["тёмная", "светлая", "dark"]} onSelect={() => run(toggle)}>
            {theme === "dark" ? <Sun /> : <Moon />}
            {theme === "dark" ? "Светлая тема" : "Тёмная тема"}
          </CommandItem>
          {username && (
            <CommandItem value="выйти" keywords={["выход", "logout", "сменить логин"]} onSelect={() => run(() => void logout())}>
              <LogOut />
              Выйти из «Резерв+» ({username})
            </CommandItem>
          )}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
