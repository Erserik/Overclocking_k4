import { useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"

import AppLayout from "@/layouts/AppLayout"

import { resetStoredDraft } from "@/lib/draftStore"
import { useRoute } from "@/lib/router"
import { writeStored } from "@/lib/storage"
import { onAnnounce, onReset } from "@/lib/sync"
import { ArenaPage } from "@/pages/ArenaPage"
import { ChecksPage } from "@/pages/ChecksPage"
import { ExperimentPage } from "@/pages/ExperimentPage"
import { JournalPage } from "@/pages/JournalPage"
import { NewOrderPage } from "@/pages/NewOrderPage"
import { OrdersPage, OPS_KEY } from "@/pages/OrdersPage"
import { StockPage } from "@/pages/StockPage"

function useCrossTabRefresh() {
  const qc = useQueryClient()
  useEffect(
    () =>
      onAnnounce(() => {
        void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "experiment" })
      }),
    [qc],
  )
  // «Чистый склад» (здесь или в другой вкладке): ключи черновика и операций относятся к удалённым заказам
  useEffect(
    () =>
      onReset(() => {
        resetStoredDraft()
        writeStored(OPS_KEY, undefined)
      }),
    [],
  )
}

export default function App() {
  const { route } = useRoute()
  useCrossTabRefresh()

  return (
    <AppLayout route={route}>
      {route === "stock" && <StockPage />}
      {route === "order" && <NewOrderPage />}
      {route === "orders" && <OrdersPage />}
      {route === "journal" && <JournalPage />}
      {route === "checks" && <ChecksPage />}
      {route === "arena" && <ArenaPage />}
      {route === "experiment" && <ExperimentPage />}
    </AppLayout>
  )
}
