// Журнал операций и «Жизнь товара»: каждое изменение остатка и резерва с ключом, менеджером и итогом после.

import { CircleAlert, Download, ScrollText, ShieldCheck } from "lucide-react"
import { useMemo, useState } from "react"

import { KeyText, ManagerTag, PageHeader, Section } from "@/components/app/bits"
import EmptyState from "@/components/shared/EmptyState"
import TablePagination from "@/components/shared/TablePagination"
import { UnitBar, UnitLegend } from "@/components/app/UnitBar"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { downloadCsv, stamp } from "@/lib/csv"
import { int, signed, time } from "@/lib/format"
import { useJournal, useOrders, useProducts } from "@/lib/queries"
import { href, replaceParams, useRoute } from "@/lib/router"
import type { JournalEntry } from "@/lib/types"
import { cn } from "@/lib/utils"

const OP_DOT: Record<string, string> = {
  reserve: "bg-unit-reserved",
  issue: "bg-unit-issued",
  cancel: "bg-unit-available",
  reject: "bg-unit-oversold",
  reset: "bg-muted-foreground/50",
}

function OpLabel({ e }: { e: JournalEntry }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap">
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", OP_DOT[e.op] ?? "bg-muted-foreground")} />
      {e.op_label}
    </span>
  )
}

function Delta({ n }: { n: number }) {
  return <span className={cn("num", n === 0 ? "text-muted-foreground" : "font-semibold")}>{signed(n)}</span>
}

function OrderLink({ e }: { e: JournalEntry }) {
  if (!e.order_id) return <span className="text-muted-foreground">—</span>
  return (
    <a href={href("orders", { focus: e.order_id })} className="font-medium text-primary underline-offset-4 hover:underline">
      {e.order_number || `#${e.order_id}`}
    </a>
  )
}

function After({ e }: { e: JournalEntry }) {
  return (
    <span className="num whitespace-nowrap">
      {int(e.on_hand_after)} · {int(e.reserved_after)} ·{" "}
      <span className={cn(e.available_after < 0 && "font-semibold text-destructive")}>{int(e.available_after)}</span>
    </span>
  )
}

const PAGE = 50

// ── Все операции ──────────────────────────────────────────────────────────────────────────────────

function Operations({ sku, order }: { sku: string; order: string }) {
  const products = useProducts()
  const orders = useOrders()
  const journal = useJournal({ sku, order })
  const rows = journal.data ?? []
  const [pageState, setPage] = useState({ page: 1, key: "" })
  const key = `${sku}|${order}`
  const page = pageState.key === key ? pageState.page : 1
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE))
  const shown = rows.slice((Math.min(page, totalPages) - 1) * PAGE, Math.min(page, totalPages) * PAGE)

  const setFilter = (next: { sku?: string; order?: string }) =>
    replaceParams("journal", { sku: next.sku ?? sku, order: next.order ?? order })

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
      <div className="grid flex-1 gap-2 sm:grid-cols-2 lg:max-w-xl">
        <Select value={sku || "all"} onValueChange={(v) => setFilter({ sku: v === "all" ? "" : v })}>
          <SelectTrigger aria-label="Товар">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все товары</SelectItem>
            {(products.data ?? []).map((p) => (
              <SelectItem key={p.sku} value={p.sku}>
                {p.sku} · {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={order || "all"} onValueChange={(v) => setFilter({ order: v === "all" ? "" : v })}>
          <SelectTrigger aria-label="Заказ">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все заказы</SelectItem>
            {(orders.data ?? []).map((o) => (
              <SelectItem key={o.id} value={String(o.id)}>
                {o.number} · {o.status_label.toLowerCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
        <Button
          variant="outline"
          disabled={rows.length === 0}
          onClick={() =>
            downloadCsv(
              `журнал_${stamp()}.csv`,
              ["id", "время", "заказ", "операция", "ключ", "менеджер", "товар", "Δ склад", "Δ резерв", "склад после", "резерв после", "доступно после", "примечание"],
              [...rows].reverse().map((e) => [e.id, e.at, e.order_number, e.op_label, e.op_key, e.session, e.sku, e.d_on_hand, e.d_reserved, e.on_hand_after, e.reserved_after, e.available_after, e.note]),
            )
          }
        >
          <Download />
          CSV
        </Button>
      </div>

      <Section bodyClassName="p-0">
        {journal.isPending ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState icon={ScrollText} title="Операций нет" hint={sku || order ? "С такими условиями ничего не нашлось — сбросьте фильтр." : "Журнал пуст: подтвердите заказ или очистите склад."} />
        ) : (
          <>
            <div className="hidden overflow-x-auto xl:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-2 pl-4 font-medium">Время</th>
                    <th className="px-2 font-medium">Заказ</th>
                    <th className="px-2 font-medium">Операция</th>
                    <th className="px-2 font-medium">Ключ</th>
                    <th className="px-2 font-medium">Менеджер</th>
                    <th className="px-2 font-medium">Товар</th>
                    <th className="px-2 text-right font-medium">Склад</th>
                    <th className="px-2 text-right font-medium">Резерв</th>
                    <th className="px-2 text-right font-medium">После: склад · резерв · доступно</th>
                    <th className="pr-4 pl-2 font-medium">Примечание</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id} className="border-b last:border-0 hover:bg-muted/40">
                      <td className="num py-2 pr-2 pl-4 whitespace-nowrap text-muted-foreground">{time(e.at)}</td>
                      <td className="px-2">
                        <OrderLink e={e} />
                      </td>
                      <td className="px-2">
                        <OpLabel e={e} />
                      </td>
                      <td className="px-2">{e.op_key ? <KeyText value={e.op_key.length > 14 ? `${e.op_key.slice(0, 12)}…` : e.op_key} className="text-[11px]" /> : <span className="text-muted-foreground">—</span>}</td>
                      <td className="px-2 text-xs">
                        <ManagerTag session={e.session} />
                      </td>
                      <td className="px-2 font-semibold">{e.sku}</td>
                      <td className="px-2 text-right">
                        <Delta n={e.d_on_hand} />
                      </td>
                      <td className="px-2 text-right">
                        <Delta n={e.d_reserved} />
                      </td>
                      <td className="px-2 text-right">
                        <After e={e} />
                      </td>
                      <td className="max-w-56 pr-4 pl-2 text-xs text-muted-foreground">{e.note || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y xl:hidden">
              {shown.map((e) => (
                <li key={e.id} className="space-y-1.5 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <OpLabel e={e} />
                      <span className="font-semibold">{e.sku}</span>
                      <OrderLink e={e} />
                    </span>
                    <span className="num text-xs text-muted-foreground">{time(e.at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                    <span>
                      склад <Delta n={e.d_on_hand} />
                    </span>
                    <span>
                      резерв <Delta n={e.d_reserved} />
                    </span>
                    <span className="text-muted-foreground">
                      после: склад {int(e.on_hand_after)}, резерв {int(e.reserved_after)}, доступно {int(e.available_after)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    {e.session && <ManagerTag session={e.session} />}
                    {e.op_key && (
                      <span className="inline-flex min-w-0 items-center gap-1">
                        ключ <KeyText value={e.op_key.length > 14 ? `${e.op_key.slice(0, 12)}…` : e.op_key} className="text-[11px]" />
                      </span>
                    )}
                    {e.note && <span className="min-w-0">{e.note}</span>}
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t">
              <TablePagination
                page={Math.min(page, totalPages)}
                totalPages={totalPages}
                totalItems={rows.length}
                pageSize={PAGE}
                onPageChange={(p) => setPage({ page: p, key })}
              />
            </div>
          </>
        )}
      </Section>
    </div>
  )
}

// ── Жизнь товара ──────────────────────────────────────────────────────────────────────────────────

function Life({ sku }: { sku: string }) {
  const products = useProducts()
  const list = products.data ?? []
  const current = list.find((p) => p.sku === sku) ?? list[0]
  const activeSku = current?.sku ?? sku
  const journal = useJournal({ sku: activeSku })

  const story = useMemo(() => {
    const chrono = [...(journal.data ?? [])].sort((a, b) => a.id - b.id)
    let issued = 0
    return chrono.map((e) => {
      if (e.op === "issue") issued -= e.d_on_hand
      return { e, issued }
    })
  }, [journal.data])

  const summary = useMemo(() => {
    const byOp = new Map<string, { label: string; count: number; dOn: number; dRes: number }>()
    for (const { e } of story) {
      const s = byOp.get(e.op) ?? { label: e.op_label, count: 0, dOn: 0, dRes: 0 }
      s.count += 1
      s.dOn += e.d_on_hand
      s.dRes += e.d_reserved
      byOp.set(e.op, s)
    }
    return [...byOp.entries()]
  }, [story])

  const first = story[0]?.e
  const last = story.at(-1)?.e
  const startOn = first ? first.on_hand_after - first.d_on_hand : 0
  const startRes = first ? first.reserved_after - first.d_reserved : 0
  const sumOn = story.reduce((s, x) => s + x.e.d_on_hand, 0)
  const sumRes = story.reduce((s, x) => s + x.e.d_reserved, 0)
  const matches = !!current && !!last && last.on_hand_after === current.on_hand && last.reserved_after === current.reserved

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Товар" className="flex flex-wrap gap-1.5">
        {list.map((p) => (
          <button
            key={p.sku}
            role="radio"
            aria-checked={p.sku === activeSku}
            onClick={() => replaceParams("journal", { tab: "life", sku: p.sku })}
            className={cn(
              "rounded-full border px-3 py-1 text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              p.sku === activeSku ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {p.sku} · {p.name}
          </button>
        ))}
      </div>

      {current && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Section title={`${current.sku} сейчас`} hint={current.name}>
            <div className="space-y-3">
              <div className="num text-sm">
                на складе <b className="text-lg">{int(current.on_hand)}</b> · в резерве <b className="text-lg">{int(current.reserved)}</b> · доступно{" "}
                <b className={cn("text-lg", current.available < 0 && "text-destructive")}>{int(current.available)}</b>
              </div>
              <UnitBar issued={story.at(-1)?.issued ?? 0} onHand={current.on_hand} reserved={current.reserved} />
              <UnitLegend withOversold={current.available < 0} />
            </div>
          </Section>

          <Section title="Итог по операциям" hint="Каждое изменение остатка объяснено строкой журнала">
            {story.length === 0 ? (
              <p className="text-sm text-muted-foreground">Операций по товару ещё не было.</p>
            ) : (
              <div className="space-y-3 text-sm">
                <table className="w-full">
                  <thead>
                    <tr className="border-b text-left text-xs text-muted-foreground">
                      <th className="py-1.5 font-medium">Операция</th>
                      <th className="py-1.5 text-right font-medium">Раз</th>
                      <th className="py-1.5 text-right font-medium">Склад</th>
                      <th className="py-1.5 text-right font-medium">Резерв</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map(([op, s]) => (
                      <tr key={op} className="border-b last:border-0">
                        <td className="py-1.5">
                          <span className="inline-flex items-center gap-1.5">
                            <span aria-hidden className={cn("size-2 rounded-full", OP_DOT[op] ?? "bg-muted-foreground")} />
                            {s.label}
                          </span>
                        </td>
                        <td className="num py-1.5 text-right">{int(s.count)}</td>
                        <td className="py-1.5 text-right">
                          <Delta n={s.dOn} />
                        </td>
                        <td className="py-1.5 text-right">
                          <Delta n={s.dRes} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div
                  className={cn(
                    "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs",
                    matches ? "border-success/30 bg-success/8" : "border-destructive/40 bg-destructive/10",
                  )}
                >
                  {matches ? <ShieldCheck className="size-4 shrink-0 text-success-ink" /> : <CircleAlert className="size-4 shrink-0 text-destructive" />}
                  <span className="num">
                    Было: склад {int(startOn)}, резерв {int(startRes)}. Операции: склад {signed(sumOn)}, резерв {signed(sumRes)}. Стало: склад{" "}
                    {int(startOn + sumOn)}, резерв {int(startRes + sumRes)}
                    {matches ? " — совпадает с текущим остатком." : " — не совпадает с текущим остатком, проверьте журнал."}
                  </span>
                </div>
              </div>
            )}
          </Section>
        </div>
      )}

      <Section title="Хронология" hint="Сверху — самое раннее. Полоса показывает единицы товара после операции">
        {journal.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : story.length === 0 ? (
          <p className="text-sm text-muted-foreground">Пусто.</p>
        ) : (
          <ol className="relative space-y-0">
            {story.map(({ e, issued }, i) => (
              <li key={e.id} className="relative grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 pb-4 last:pb-0">
                <span aria-hidden className="relative flex justify-center">
                  <span className={cn("z-10 mt-1 size-3 rounded-full ring-4 ring-card", OP_DOT[e.op] ?? "bg-muted-foreground")} />
                  {i < story.length - 1 && <span className="absolute top-4 bottom-0 w-px bg-border" />}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
                    <span className="font-semibold">{e.op_label}</span>
                    {e.order_id ? <OrderLink e={e} /> : null}
                    {e.session && <ManagerTag session={e.session} className="text-xs text-muted-foreground" />}
                    {e.op_key && <KeyText value={e.op_key.length > 14 ? `${e.op_key.slice(0, 12)}…` : e.op_key} className="text-[11px]" />}
                    <span className="num ml-auto text-xs text-muted-foreground">{time(e.at)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                    <UnitBar size="sm" issued={issued} onHand={e.on_hand_after} reserved={e.reserved_after} />
                    <span className="num text-xs text-muted-foreground">
                      склад <Delta n={e.d_on_hand} /> → {int(e.on_hand_after)} · резерв <Delta n={e.d_reserved} /> → {int(e.reserved_after)} · доступно{" "}
                      {int(e.available_after)}
                    </span>
                  </div>
                  {e.note && <p className="text-xs text-muted-foreground">{e.note}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </div>
  )
}

export function JournalPage() {
  const { params } = useRoute()
  const tab = params.get("tab") === "life" ? "life" : "ops"
  const sku = params.get("sku") ?? ""
  const order = params.get("order") ?? ""

  return (
    <div className="space-y-5">
      <PageHeader
        title="Журнал"
        description="Каждая строка — изменение одного товара: заказ, операция, ключ повтора, кто сделал и остатки после. Отказы по дефициту тоже записываются — с нулевыми изменениями."
      />
      <Tabs value={tab} onValueChange={(v) => replaceParams("journal", v === "life" ? { tab: "life", sku } : { sku, order })}>
        <TabsList>
          <TabsTrigger value="ops">Операции</TabsTrigger>
          <TabsTrigger value="life">Жизнь товара</TabsTrigger>
        </TabsList>
        <TabsContent value="ops" className="pt-2">
          {tab === "ops" && <Operations sku={sku} order={order} />}
        </TabsContent>
        <TabsContent value="life" className="pt-2">
          {tab === "life" && <Life sku={sku} />}
        </TabsContent>
      </Tabs>
    </div>
  )
}
