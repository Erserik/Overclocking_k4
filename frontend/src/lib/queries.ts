// Серверное состояние через TanStack Query: склад, заказы, журнал, сверка — с опросом раз в 3 с
// (вторая вкладка видит изменения первой) и мгновенным обновлением по сигналу из sync.ts.

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import * as api from "./api"
import { announce, announceReset } from "./sync"

export const POLL_MS = 3000

export const qk = {
  products: ["products"] as const,
  orders: ["orders"] as const,
  check: ["check"] as const,
  journal: (sku = "", order = "") => ["journal", sku, order] as const,
  experiment: ["experiment"] as const,
  seed: ["seed"] as const,
}

/** Исходные данные склада. 404 — сервер ещё без редактора: тогда кнопку не показываем. */
export const useSeed = () => useQuery({ queryKey: qk.seed, queryFn: api.getSeed, retry: false, staleTime: 10_000 })

export const useProducts = () => useQuery({ queryKey: qk.products, queryFn: api.getProducts, refetchInterval: POLL_MS })
export const useOrders = () => useQuery({ queryKey: qk.orders, queryFn: api.getOrders, refetchInterval: POLL_MS })
export const useCheck = () => useQuery({ queryKey: qk.check, queryFn: api.getCheck, refetchInterval: POLL_MS })
export const useExperiment = () => useQuery({ queryKey: qk.experiment, queryFn: api.getExperiment, retry: false })

export function useJournal(filter: { sku?: string; order?: string } = {}) {
  const sku = filter.sku ?? ""
  const order = filter.order ?? ""
  return useQuery({
    queryKey: qk.journal(sku, order),
    queryFn: () => api.getJournal({ sku, order }),
    refetchInterval: POLL_MS,
    placeholderData: keepPreviousData,
  })
}

/** Сколько единиц каждого SKU выдано со склада после последнего «Чистого склада» — по журналу. */
export function useIssuedBySku() {
  const journal = useJournal()
  return useMemo(() => {
    const out: Record<string, number> = {}
    for (const e of journal.data ?? []) if (e.op === "issue") out[e.sku] = (out[e.sku] ?? 0) - e.d_on_hand
    return out
  }, [journal.data])
}

/** После записи: перечитать всё складское в этой вкладке и сказать остальным вкладкам. */
export function useStockChanged() {
  const qc = useQueryClient()
  return useCallback(
    (msg: "changed" | "reset" = "changed") => {
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "experiment" })
      if (msg === "reset") announceReset()
      else announce({ type: "changed" })
    },
    [qc],
  )
}
