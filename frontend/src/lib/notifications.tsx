// Уведомления: лента журнала GET /api/journal/?after=<последний id> раз в 2,5 с.
// События другого менеджера — всплывающее сообщение, звук и запись в колокольчике; свои — молча.
// Системные: товар закончился (доступно 0) — золотое предупреждение, перепродан (доступно < 0) — красное.

import { useQueryClient } from "@tanstack/react-query"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

import * as api from "./api"
import { units } from "./format"
import { useManager } from "./manager"
import { href } from "./router"
import { isNotifMuted, playBeep } from "./sound"
import { readStored, writeStored } from "./storage"
import { onReset } from "./sync"
import type { JournalEntry } from "./types"

export type NotifKind = "reserve" | "issue" | "cancel" | "reject" | "reset" | "out" | "oversold"

export type AppNotification = {
  id: string
  kind: NotifKind
  title: string
  message?: string
  at: string
  read: boolean
  link?: string
  session?: string
}

const STORE_KEY = "reserve:notifications"
const POLL_MS = 2500
const MAX_ITEMS = 60

type Ctx = {
  items: AppNotification[]
  unread: number
  markRead: (id: string) => void
  markAllRead: () => void
  clear: () => void
}

const NotificationsContext = createContext<Ctx | null>(null)

/** Заказ-сеанс «Менеджер 1/2»; арена (X, Y, «повтор X») и служебные записи — не менеджеры. */
function isManagerSession(s: string) {
  return /^Менеджер \d$/.test(s.trim())
}

function shortOf(e: JournalEntry): number {
  const m = /нужно (\d+), доступно (-?\d+)/.exec(e.note ?? "")
  if (!m) return 0
  const need = Number(m[1])
  const avail = Number(m[2])
  return Math.max(0, need - Math.max(avail, 0))
}

/** Записи журнала одной операции (по строке на товар) → одно уведомление. */
function groupEvents(events: JournalEntry[]) {
  const groups: JournalEntry[][] = []
  for (const e of events) {
    const last = groups.at(-1)
    const k = (x: JournalEntry) => `${x.op}|${x.order_id ?? ""}|${x.op_key}|${x.session}`
    if (last && k(last[0]) === k(e)) last.push(e)
    else groups.push([e])
  }
  return groups
}

function describe(group: JournalEntry[]): Omit<AppNotification, "id" | "read"> | null {
  const e = group[0]
  const who = e.session || "Кто-то"
  const list = (f: (x: JournalEntry) => number) =>
    group
      .filter((x) => f(x) !== 0)
      .map((x) => `${Math.abs(f(x))} × ${x.sku}`)
      .join(", ")
  const avail = group.map((x) => `${x.sku} ${x.available_after}`).join(", ")
  const order = e.order_number || (e.order_id ? `#${e.order_id}` : "")
  const toOrder = e.order_id ? href("orders", { focus: e.order_id }) : href("orders")
  switch (e.op) {
    case "reserve":
      return {
        kind: "reserve",
        title: `${who} зарезервировал ${list((x) => x.d_reserved)}`,
        message: `${order} · доступно: ${avail}`,
        at: e.at,
        link: toOrder,
        session: e.session,
      }
    case "issue":
      return {
        kind: "issue",
        title: `Выдача по ${order}: ${list((x) => x.d_on_hand)}`,
        message: `${who} · на складе: ${group.map((x) => `${x.sku} ${x.on_hand_after}`).join(", ")}`,
        at: e.at,
        link: toOrder,
        session: e.session,
      }
    case "cancel":
      return {
        kind: "cancel",
        title: `Отмена ${order} — резерв освобождён`,
        message: `${who} · вернулось в доступное: ${list((x) => x.d_reserved)}`,
        at: e.at,
        link: toOrder,
        session: e.session,
      }
    case "reject": {
      const lacking = group.filter((x) => shortOf(x) > 0)
      const text = lacking.map((x) => `${shortOf(x)} × ${x.sku}`).join(", ")
      return {
        kind: "reject",
        title: `Отказ: не хватает ${text || "товара"}`,
        message: `${who} · заказ не создан, склад не изменился`,
        at: e.at,
        link: href("journal", { tab: "life", sku: lacking[0]?.sku ?? e.sku }),
        session: e.session,
      }
    }
    case "reset":
      return { kind: "reset", title: "Склад очищен — исходные остатки", message: "Заказы и журнал удалены", at: e.at, link: href("stock") }
    default:
      return null
  }
}

const TOAST: Record<NotifKind, (title: string, o: Parameters<typeof toast>[1]) => void> = {
  reserve: (t, o) => toast.info(t, o),
  issue: (t, o) => toast.success(t, o),
  cancel: (t, o) => toast(t, o),
  reject: (t, o) => toast.warning(t, o),
  reset: (t, o) => toast.info(t, o),
  out: (t, o) => toast.warning(t, o),
  oversold: (t, o) => toast.error(t, o),
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { manager } = useManager()
  const qc = useQueryClient()
  const [items, setItems] = useState<AppNotification[]>(() => readStored<AppNotification[]>(STORE_KEY, []))
  /** Курсор ленты: последнее увиденное событие (id и время). id после «Чистого склада» начинаются заново,
   *  поэтому одного id мало — сверяем и время записи. */
  const last = useRef<{ id: number; at: string } | null>(null)
  const avail = useRef<Record<string, number> | null>(null)
  const localResetAt = useRef(0)
  const managerRef = useRef(manager)
  managerRef.current = manager

  useEffect(() => writeStored(STORE_KEY, items), [items])
  // «Чистый склад» обнуляет и id журнала (бэкенд сбрасывает счётчик SQLite) — курсор ленты тоже с нуля
  useEffect(
    () =>
      onReset(() => {
        localResetAt.current = Date.now()
        if (last.current != null) last.current = { id: 0, at: "" }
      }),
    [],
  )

  const push = useCallback((list: AppNotification[]) => {
    if (!list.length) return
    setItems((prev) => [...[...list].reverse(), ...prev].slice(0, MAX_ITEMS))
  }, [])

  useEffect(() => {
    let stopped = false
    let busy = false

    async function init() {
      // Старт: история не нужна — слушаем только то, что случится дальше
      try {
        const [journal, products] = await Promise.all([api.getJournal(), api.getProducts()])
        const top = journal.reduce<JournalEntry | null>((m, e) => (m == null || e.id > m.id ? e : m), null)
        last.current = top ? { id: top.id, at: top.at } : { id: 0, at: "" }
        avail.current = Object.fromEntries(products.map((p) => [p.sku, p.available]))
      } catch {
        // сервер недоступен — попробуем на следующем такте
      }
    }

    async function tick() {
      if (busy || stopped || document.visibilityState === "hidden") return
      busy = true
      try {
        if (last.current == null || avail.current == null) {
          await init()
          return
        }
        const cur = last.current
        // Просим на одно событие раньше: первым должно прийти последнее увиденное. Если его нет или оно другое —
        // журнал начался заново (сброс склада из другого браузера), читаем ленту с начала.
        let events = await api.getJournal({ after: Math.max(cur.id - 1, 0) })
        if (cur.id > 0) {
          const head = events[0]
          if (head && head.id === cur.id && head.at === cur.at) events = events.slice(1)
          else events = await api.getJournal({ after: 0 })
        }
        if (!events.length) return
        const tail = events[events.length - 1]
        last.current = { id: tail.id, at: tail.at }
        void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "experiment" })

        const me = managerRef.current
        const fresh: AppNotification[] = []
        for (const group of groupEvents(events)) {
          const e = group[0]
          const own = e.session === me
          const arena = e.session !== "" && !isManagerSession(e.session)
          const n = describe(group)
          if (n && !own && !arena && !(n.kind === "reset" && Date.now() - localResetAt.current < 8000)) {
            fresh.push({ ...n, id: `j${e.id}`, read: false })
          }
          // Системные — по любому событию, в том числе своему
          for (const x of group) {
            const before = avail.current?.[x.sku]
            if (x.op !== "reset" && before != null && before > 0 && x.available_after === 0)
              fresh.push({
                id: `out${x.id}`,
                kind: "out",
                title: `${x.sku} закончился — доступно 0`,
                message:
                  x.on_hand_after > 0
                    ? `На складе ${units(x.on_hand_after)}, все в резерве. Новые заказы на ${x.sku} получат отказ.`
                    : `На складе не осталось ни одной штуки. Новые заказы на ${x.sku} получат отказ.`,
                at: x.at,
                read: false,
                link: href("journal", { tab: "life", sku: x.sku }),
              })
            if (before != null && before >= 0 && x.available_after < 0)
              fresh.push({
                id: `over${x.id}`,
                kind: "oversold",
                title: `${x.sku} перепродан: доступно ${x.available_after}`,
                message: "Резерв больше остатка — двойная продажа",
                at: x.at,
                read: false,
                link: href("journal", { tab: "life", sku: x.sku }),
              })
            if (avail.current) avail.current[x.sku] = x.available_after
          }
        }
        if (!fresh.length) return
        push(fresh)
        if (!isNotifMuted()) playBeep()
        if (fresh.length > 4) {
          toast.info(`Новых событий: ${fresh.length}`, { description: "Откройте колокольчик, чтобы посмотреть все" })
        } else {
          for (const n of fresh) {
            TOAST[n.kind](n.title, {
              description: n.message,
              action: n.link ? { label: "Открыть", onClick: () => (window.location.hash = n.link!.slice(1)) } : undefined,
            })
          }
        }
      } catch {
        // нет связи — следующий такт догонит пропущенное по ?after
      } finally {
        busy = false
      }
    }

    void tick()
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => {
      stopped = true
      window.clearInterval(id)
    }
  }, [qc, push])

  const value = useMemo<Ctx>(
    () => ({
      items,
      unread: items.filter((n) => !n.read).length,
      markRead: (id) => setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n))),
      markAllRead: () => setItems((prev) => prev.map((n) => ({ ...n, read: true }))),
      clear: () => setItems([]),
    }),
    [items],
  )

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

export function useNotifications() {
  const v = useContext(NotificationsContext)
  if (!v) throw new Error("useNotifications вне NotificationsProvider")
  return v
}

