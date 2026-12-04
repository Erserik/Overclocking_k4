// Маршруты на хэше: #/stock, #/order, #/orders, #/journal?sku=N1&order=3, #/arena, #/experiment.
// Обновление страницы оставляет на том же экране с теми же фильтрами.

import { useMemo, useSyncExternalStore } from "react"

export const ROUTES = ["stock", "order", "orders", "journal", "checks", "arena", "experiment"] as const
export type Route = (typeof ROUTES)[number]

function subscribe(cb: () => void) {
  window.addEventListener("hashchange", cb)
  return () => window.removeEventListener("hashchange", cb)
}

export function parseHash(hash: string): { route: Route; params: URLSearchParams } {
  const h = hash.replace(/^#\/?/, "")
  const [path, query = ""] = h.split("?")
  const route = (ROUTES as readonly string[]).includes(path) ? (path as Route) : "stock"
  return { route, params: new URLSearchParams(query) }
}

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash, () => "")
  return useMemo(() => parseHash(hash), [hash])
}

export function href(route: Route, params?: Record<string, string | number | null | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params ?? {})) if (v != null && v !== "") q.set(k, String(v))
  const s = q.toString()
  return `#/${route}${s ? `?${s}` : ""}`
}

export function navigate(route: Route, params?: Record<string, string | number | null | undefined>) {
  window.location.hash = href(route, params).slice(1)
}

/** Поменять параметры текущего экрана, не добавляя шагов в историю. */
export function replaceParams(route: Route, params: Record<string, string | number | null | undefined>) {
  window.history.replaceState(null, "", href(route, params))
  window.dispatchEvent(new HashChangeEvent("hashchange"))
}
