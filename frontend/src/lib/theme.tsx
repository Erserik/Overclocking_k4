// Светлая / тёмная тема. По умолчанию — как в системе; выбор хранится в localStorage.
// Класс .dark ставится ещё в index.html до отрисовки, чтобы не мигало.

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"

import { readStored, writeStored } from "./storage"

export type Theme = "light" | "dark"
const KEY = "reserve:theme"

function initialTheme(): Theme {
  const saved = readStored<unknown>(KEY, null, "local")
  if (saved === "light" || saved === "dark") return saved
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

type Ctx = { theme: Theme; toggle: () => void }
const ThemeContext = createContext<Ctx | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark")
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101922" : "#eaf4f1")
  }, [theme])

  const value = useMemo<Ctx>(
    () => ({
      theme,
      toggle: () =>
        setTheme((t) => {
          const next = t === "dark" ? "light" : "dark"
          writeStored(KEY, next, "local")
          return next
        }),
    }),
    [theme],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const v = useContext(ThemeContext)
  if (!v) throw new Error("useTheme вне ThemeProvider")
  return v
}
