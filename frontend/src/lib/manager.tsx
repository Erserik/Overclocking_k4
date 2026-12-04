// Кто работает в этой вкладке: «Менеджер 1» или «Менеджер 2». Уходит в поле session запросов.
// Выбор вкладки — в sessionStorage (две вкладки = два менеджера, и после F5 каждая помнит своего),
// последний выбор — в localStorage, чтобы новая вкладка открывалась с ним.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"

import { readStored, writeStored } from "./storage"

export const MANAGERS = ["Менеджер 1", "Менеджер 2"] as const
export type Manager = (typeof MANAGERS)[number]

const KEY = "reserve:manager"

function isManager(v: unknown): v is Manager {
  return typeof v === "string" && (MANAGERS as readonly string[]).includes(v)
}

function initialManager(): Manager {
  const own = readStored<unknown>(KEY, null, "session")
  if (isManager(own)) return own
  const last = readStored<unknown>(KEY, null, "local")
  return isManager(last) ? last : "Менеджер 1"
}

type Ctx = { manager: Manager; setManager: (m: Manager) => void }
const ManagerContext = createContext<Ctx | null>(null)

export function ManagerProvider({ children }: { children: ReactNode }) {
  const [manager, setState] = useState<Manager>(initialManager)

  useEffect(() => {
    writeStored(KEY, manager, "session")
    document.title = `Резерв+ · ${manager}`
  }, [manager])

  const value = useMemo<Ctx>(
    () => ({
      manager,
      setManager: (m) => {
        writeStored(KEY, m, "session")
        writeStored(KEY, m, "local")
        setState(m)
      },
    }),
    [manager],
  )
  return <ManagerContext.Provider value={value}>{children}</ManagerContext.Provider>
}

export function useManager() {
  const v = useContext(ManagerContext)
  if (!v) throw new Error("useManager вне ManagerProvider")
  return v
}

/** «Менеджер 1» / X → 1, «Менеджер 2» / Y → 2, иначе null */
export function managerIndex(session: string | null | undefined): 1 | 2 | null {
  if (!session) return null
  const s = session.trim()
  if (s === "X" || s.endsWith("1")) return 1
  if (s === "Y" || s.endsWith("2")) return 2
  return null
}
