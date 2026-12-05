// Редактор исходных данных склада. Кейс: «жюри сможет изменить входные значения и повторить сценарий;
// можно дополнить набор своими учебными записями, сохранив исходный пример». Применение начинает склад
// заново (заказы и журнал очищаются для обоих менеджеров), как «Чистый склад». Правила проверяет сервер,
// здесь — та же проверка заранее, чтобы ошибка была видна у поля сразу.

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Database, Lock, Plus, RotateCcw, Trash2 } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import ConfirmDialog from "@/components/shared/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import * as api from "@/lib/api"
import { qk, useSeed, useStockChanged } from "@/lib/queries"
import {
  cellKey,
  describeOriginal,
  emptyRow,
  hasErrors,
  MAX_ROWS,
  serverErrors,
  toDraft,
  toPayload,
  validateDraft,
  type DraftRow,
  type SeedErrors,
  type SeedField,
} from "@/lib/seed"
import { cn } from "@/lib/utils"

let seq = 0
const uid = () => `seed-row-${++seq}`

const FIELDS: { key: SeedField; label: string; placeholder: string; numeric?: boolean; max: number }[] = [
  { key: "sku", label: "SKU", placeholder: "N2", max: 20 },
  { key: "name", label: "Название", placeholder: "Тетрадь", max: 120 },
  { key: "price", label: "Цена, тг", placeholder: "0", numeric: true, max: 9 },
  { key: "on_hand", label: "На складе", placeholder: "0", numeric: true, max: 6 },
]
const GRID = "md:grid-cols-[8rem_minmax(0,1fr)_7rem_6.5rem_2.25rem]"

/** Кнопка на «Складе». Сервер без редактора (404) — кнопки нет. */
export function SeedEditorButton() {
  const seed = useSeed()
  const [open, setOpen] = useState(false)
  if (seed.error instanceof api.ApiError && seed.error.status === 404) return null
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={!seed.data}>
        <Database />
        Исходные данные
        {seed.data?.custom && <span className="size-2 rounded-full bg-warning" title="Изменены" />}
      </Button>
      {open && seed.data && <SeedEditorDialog state={seed.data} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Подпись на «Складе» и в «Проверках жюри»: данные изменены, исходный пример можно вернуть. */
export function SeedChangedNote({ forChecks = false }: { forChecks?: boolean }) {
  const seed = useSeed()
  if (!seed.data?.custom) return null
  return (
    <div role="status" className="flex items-start gap-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
      <Database className="mt-0.5 size-4 shrink-0" />
      <span>
        {forChecks
          ? `Исходные данные склада изменены. Проверки жюри рассчитаны на исходный пример из кейса (${describeOriginal(seed.data.original)}) и могут не сойтись. Вернуть его: «Склад» → «Исходные данные».`
          : `Склад начат с изменённых исходных данных. Исходный пример из кейса: ${describeOriginal(seed.data.original)} — вернуть его можно в «Исходные данные».`}
      </span>
    </div>
  )
}

function SeedEditorDialog({ state, onClose }: { state: api.SeedState; onClose: () => void }) {
  const qc = useQueryClient()
  const changed = useStockChanged()
  const locked = state.original.map((r) => r.sku)
  const [rows, setRows] = useState<DraftRow[]>(() => toDraft(state.rows, locked, uid))
  const [errors, setErrors] = useState<SeedErrors>({ cells: {} })
  const [confirm, setConfirm] = useState<null | "apply" | "restore">(null)

  const done = (d: api.SeedState, text: string) => {
    qc.setQueryData(qk.seed, { rows: d.rows, custom: d.custom, original: d.original })
    changed("reset")
    toast.success(text)
    onClose()
  }
  const fail = (e: unknown, what: string) => {
    if (e instanceof api.ApiError && e.status === 400) {
      setErrors(serverErrors(e.body?.fields))
      toast.error(`${what}: исправьте отмеченные поля`)
    } else toast.error(`${what}: ${e instanceof Error ? e.message : "ошибка"}`)
  }
  const apply = useMutation({
    mutationFn: () => api.putSeed(toPayload(rows)),
    onSuccess: (d) => done(d, "Склад начат заново с новых исходных данных: заказы и журнал очищены"),
    onError: (e) => fail(e, "Данные не применены"),
  })
  const restore = useMutation({
    mutationFn: api.restoreSeed,
    onSuccess: (d) => done(d, "Вернули исходный пример N1, P1, F1: склад начат заново"),
    onError: (e) => fail(e, "Исходный пример не вернули"),
  })
  const busy = apply.isPending || restore.isPending

  const edit = (i: number, id: string, key: SeedField, value: string) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [key]: value } : r)))
    setErrors((e) => {
      const k = cellKey(i, key)
      if (!(k in e.cells)) return e
      const cells = { ...e.cells }
      delete cells[k]
      return { ...e, cells }
    })
  }
  const remove = (id: string) => {
    setRows((rs) => rs.filter((r) => r.id !== id))
    setErrors({ cells: {} })
  }
  const onApply = () => {
    const e = validateDraft(rows, locked)
    setErrors(e)
    if (hasErrors(e)) toast.error("Исправьте отмеченные поля")
    else setConfirm("apply")
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Исходные данные склада</DialogTitle>
          <DialogDescription>
            С этих данных начинается склад и «Чистый склад». Меняйте цену и количество, добавляйте свои учебные товары.
            Исходный пример N1, P1, F1 остаётся: удалить его нельзя, вернуть — одной кнопкой.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className={cn("hidden gap-2 px-0.5 text-xs font-medium text-muted-foreground md:grid", GRID)} aria-hidden>
            {FIELDS.map((f) => (
              <span key={f.key} className={cn(f.numeric && "text-right")}>
                {f.label}
              </span>
            ))}
          </div>
          <ul className="space-y-3 md:space-y-2">
            {rows.map((r, i) => (
              <li
                key={r.id}
                className={cn("grid grid-cols-2 gap-2 rounded-lg border p-3 md:items-start md:rounded-none md:border-0 md:p-0", GRID)}
              >
                {FIELDS.map((f) => {
                  const err = errors.cells[cellKey(i, f.key)]
                  const id = `${r.id}-${f.key}`
                  const fixed = f.key === "sku" && r.locked
                  return (
                    <div key={f.key} className={cn("min-w-0", f.key === "name" && "col-span-2 md:col-span-1")}>
                      <label htmlFor={id} className="mb-1 block text-xs text-muted-foreground md:sr-only">
                        {f.label}
                      </label>
                      <Input
                        id={id}
                        value={r[f.key]}
                        onChange={(e) => edit(i, r.id, f.key, e.target.value)}
                        readOnly={fixed}
                        inputMode={f.numeric ? "numeric" : undefined}
                        placeholder={f.placeholder}
                        maxLength={f.max}
                        autoComplete="off"
                        title={fixed ? "Исходный товар: SKU не меняется, удалить нельзя" : undefined}
                        aria-invalid={err ? true : undefined}
                        aria-describedby={err ? `${id}-err` : undefined}
                        className={cn(f.numeric && "num text-right", fixed && "bg-muted/60 font-semibold")}
                      />
                      {err && (
                        <p id={`${id}-err`} className="mt-1 text-xs text-destructive">
                          {err}
                        </p>
                      )}
                    </div>
                  )
                })}
                <div className="col-span-2 flex justify-end md:col-span-1">
                  {r.locked ? (
                    <span className="inline-flex size-9 items-center justify-center text-muted-foreground" title="Исходный товар — удалить нельзя">
                      <Lock className="size-4" aria-hidden />
                      <span className="sr-only">Исходный товар {r.sku} — удалить нельзя</span>
                    </span>
                  ) : (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Удалить товар ${r.sku || `в строке ${i + 1}`}`} onClick={() => remove(r.id)}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {errors.rows && (
            <p role="alert" className="text-sm text-destructive">
              {errors.rows}
            </p>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, emptyRow(uid)])} disabled={rows.length >= MAX_ROWS}>
            <Plus />
            Добавить товар
          </Button>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => setConfirm("restore")} disabled={busy || !state.custom}>
            <RotateCcw />
            Вернуть исходные N1, P1, F1
          </Button>
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              Отмена
            </Button>
            <Button type="button" onClick={onApply} disabled={busy}>
              {apply.isPending ? "Применяем…" : "Применить и начать с чистого склада"}
            </Button>
          </div>
        </DialogFooter>

        <ConfirmDialog
          open={confirm === "apply"}
          onOpenChange={(o) => !o && setConfirm(null)}
          icon={Database}
          destructive={false}
          title="Начать склад с новых данных?"
          description="Склад начнётся заново с этих исходных данных. Заказы и журнал будут очищены для обоих менеджеров."
          confirmLabel="Применить"
          cancelLabel="Вернуться к правке"
          onConfirm={() => {
            setConfirm(null)
            apply.mutate()
          }}
        />
        <ConfirmDialog
          open={confirm === "restore"}
          onOpenChange={(o) => !o && setConfirm(null)}
          icon={RotateCcw}
          destructive={false}
          title="Вернуть исходный пример?"
          description="Останутся только N1, P1, F1 с ценами и количествами из кейса. Заказы и журнал будут очищены для обоих менеджеров."
          confirmLabel="Вернуть исходные"
          cancelLabel="Оставить как есть"
          onConfirm={() => {
            setConfirm(null)
            restore.mutate()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
