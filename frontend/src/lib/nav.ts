import { ClipboardList, FilePlus2, FlaskConical, History, ListChecks, Swords, Warehouse, Briefcase, Trophy, type LucideIcon } from "lucide-react"

import type { Route } from "./router"

export type NavItem = { route: Route; label: string; short: string; icon: LucideIcon; hint: string }
export type NavGroup = { title: string; icon: LucideIcon; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    title: "Работа менеджера",
    icon: Briefcase,
    items: [
      { route: "stock", label: "Склад", short: "Склад", icon: Warehouse, hint: "остатки, резерв, доступно" },
      { route: "order", label: "Новый заказ", short: "Заказ", icon: FilePlus2, hint: "подтвердить и зарезервировать" },
      { route: "orders", label: "Заказы", short: "Заказы", icon: ClipboardList, hint: "выдача, отмена, повтор" },
      { route: "journal", label: "Журнал", short: "Журнал", icon: History, hint: "операции и жизнь товара" },
    ],
  },
  {
    title: "Испытания",
    icon: Trophy,
    items: [
      { route: "checks", label: "Проверки жюри", short: "Жюри", icon: ListChecks, hint: "контрольные прогоны из задания" },
      { route: "arena", label: "Арена менеджеров", short: "Арена", icon: Swords, hint: "два менеджера, последний товар" },
      { route: "experiment", label: "Эксперимент A/B/C", short: "A/B/C", icon: FlaskConical, hint: "12 прогонов на режим" },
    ],
  },
]

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items)
