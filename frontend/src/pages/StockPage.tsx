import { useMutation } from "@tanstack/react-query"
import { CircleAlert, History, RotateCcw, ShieldCheck } from "lucide-react"
import { toast } from "sonner"

import { Figure, PageHeader, Section } from "@/components/app/bits"
import { SeedChangedNote, SeedEditorButton } from "@/components/app/SeedEditor"
import { UnitBar, UnitLegend } from "@/components/app/UnitBar"
import ConfirmDialog from "@/components/shared/ConfirmDialog"
import HeaderStat from "@/components/shared/HeaderStat"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import * as api from "@/lib/api"
import { int, money } from "@/lib/format"
import { useCheck, useIssuedBySku, useProducts, useStockChanged } from "@/lib/queries"
import { href } from "@/lib/router"
import type { Product } from "@/lib/types"
import { cn } from "@/lib/utils"

function ResetButton() {
  const changed = useStockChanged()
  const reset = useMutation({
    mutationFn: api.resetStock,
    onSuccess: () => {
      changed("reset")
      toast.success("Склад очищен: исходные остатки, резервов нет, заказы и журнал удалены")
    },
    onError: (e) => toast.error(`Склад не очищен: ${e instanceof Error ? e.message : "ошибка"}`),
  })

  return (
    <ConfirmDialog
      icon={RotateCcw}
      title="Вернуть склад к исходному?"
      description="Остатки станут как в исходных данных склада, резервы — нулевые. Все заказы и журнал удаляются для обоих менеджеров. Так начинается каждый контрольный прогон."
      confirmLabel="Очистить склад"
      cancelLabel="Оставить как есть"
      onConfirm={() => reset.mutate()}
    >
      <Button variant="outline" disabled={reset.isPending}>
        <RotateCcw />
        Чистый склад
      </Button>
    </ConfirmDialog>
  )
}

function CheckLine() {
  const check = useCheck()
  if (!check.data) return null
  const bad = check.data.skus.filter((s) => !s.ok)
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm",
        check.data.ok ? "border-success/30 bg-success/8" : "border-destructive/40 bg-destructive/10",
      )}
    >
      {check.data.ok ? (
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success-ink" />
      ) : (
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      )}
      <span>
        {check.data.ok ? (
          <>Сверка сходится: резерв каждого товара равен сумме резервов активных заказов, остатки не ниже нуля.</>
        ) : (
          <>
            Сверка не сходится:{" "}
            {bad.map((s) => `${s.sku} — резерв ${s.reserved}, по активным заказам ${s.sum_active}`).join("; ")}.
          </>
        )}
      </span>
    </div>
  )
}

function availableTone(p: Product) {
  if (p.available < 0) return "bad" as const
  return undefined
}

function HistoryLink({ sku }: { sku: string }) {
  return (
    <a
      href={href("journal", { tab: "life", sku })}
      className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
    >
      <History className="size-3.5" />
      История
    </a>
  )
}

export function StockPage() {
  const products = useProducts()
  const issued = useIssuedBySku()
  const list = products.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title="Склад"
        description="Доступно = на складе − в резерве. Новый заказ резервирует только доступное; данные обновляются каждые 3 секунды и сразу после действий во второй вкладке."
        actions={
          <>
            {list.length > 0 && (
              <>
                <HeaderStat label="Доступно" value={`${int(list.reduce((n, p) => n + p.available, 0))} шт.`} dotClass="bg-unit-available" />
                <HeaderStat label="В резерве" value={`${int(list.reduce((n, p) => n + p.reserved, 0))} шт.`} dotClass="bg-unit-reserved" />
              </>
            )}
            <SeedEditorButton />
            <ResetButton />
          </>
        }
      />

      <SeedChangedNote />
      <CheckLine />

      <Section bodyClassName="p-0">
        {products.isPending ? (
          <div className="space-y-3 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : list.length === 0 ? (
          <p className="p-6 text-sm text-muted-foreground">
            Товаров нет. Нажмите «Чистый склад», чтобы загрузить учебный набор.
          </p>
        ) : (
          <>
            {/* Широкий экран — таблица */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4">Товар</TableHead>
                    <TableHead className="text-right">Цена</TableHead>
                    <TableHead className="text-right">На складе</TableHead>
                    <TableHead className="text-right">В резерве</TableHead>
                    <TableHead className="text-right">Доступно</TableHead>
                    <TableHead className="w-[38%] pr-4">Единицы</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((p) => (
                    <TableRow key={p.sku}>
                      <TableCell className="py-3 pl-4">
                        <div className="font-semibold">{p.sku}</div>
                        <div className="text-xs text-muted-foreground">{p.name}</div>
                      </TableCell>
                      <TableCell className="num text-right">{money(p.price)}</TableCell>
                      <TableCell className="num text-right text-base font-semibold">{int(p.on_hand)}</TableCell>
                      <TableCell className="num text-right text-base font-semibold">{int(p.reserved)}</TableCell>
                      <TableCell
                        className={cn("num text-right text-base font-semibold", availableTone(p) === "bad" && "text-destructive")}
                      >
                        {int(p.available)}
                      </TableCell>
                      <TableCell className="pr-4">
                        <div className="flex items-center justify-between gap-3">
                          <UnitBar issued={issued[p.sku] ?? 0} onHand={p.on_hand} reserved={p.reserved} />
                          <HistoryLink sku={p.sku} />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Телефон — карточки, без прокрутки вбок */}
            <ul className="divide-y md:hidden">
              {list.map((p) => (
                <li key={p.sku} className="space-y-3 p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-semibold">{p.sku}</span>{" "}
                      <span className="text-sm text-muted-foreground">{p.name}</span>
                    </div>
                    <span className="num shrink-0 text-sm text-muted-foreground">{money(p.price)}</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <Figure label="На складе" value={int(p.on_hand)} />
                    <Figure label="В резерве" value={int(p.reserved)} />
                    <Figure label="Доступно" value={int(p.available)} tone={availableTone(p)} />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <UnitBar issued={issued[p.sku] ?? 0} onHand={p.on_hand} reserved={p.reserved} />
                    <HistoryLink sku={p.sku} />
                  </div>
                </li>
              ))}
            </ul>

            <div className="border-t px-4 py-3">
              <UnitLegend withOversold={list.some((p) => p.available < 0)} />
            </div>
          </>
        )}
      </Section>
    </div>
  )
}
