// Хранение состояния вкладки. sessionStorage — своё у каждой вкладки и переживает обновление страницы:
// так две вкладки работают как два независимых менеджера, а черновик с ключом не теряется при F5.

import { useCallback, useRef, useState } from "react"

export type Area = "session" | "local"

function storage(area: Area): Storage | null {
  try {
    return area === "session" ? window.sessionStorage : window.localStorage
  } catch {
    return null
  }
}

export function readStored<T>(key: string, fallback: T, area: Area = "session"): T {
  try {
    const raw = storage(area)?.getItem(key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

export function writeStored(key: string, value: unknown, area: Area = "session") {
  try {
    if (value === undefined) storage(area)?.removeItem(key)
    else storage(area)?.setItem(key, JSON.stringify(value))
  } catch {
    // приватный режим или квота — работаем без сохранения
  }
}

/** useState, который пишет в хранилище синхронно — до отправки запроса, а не после отрисовки.
 *  Сохранённый объект дополняется полями по умолчанию: вкладка могла сохранить его прошлой версией приложения. */
export function useStoredState<T>(key: string, initial: () => T, area: Area = "session") {
  const [value, setValue] = useState<T>(() => {
    const stored = readStored<T | undefined>(key, undefined, area)
    if (stored === undefined || stored === null) return initial()
    const base = initial()
    const isPlain = (x: unknown) => typeof x === "object" && x !== null && !Array.isArray(x)
    return isPlain(base) && isPlain(stored) ? ({ ...base, ...stored } as T) : stored
  })
  const ref = useRef(value)
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const v = typeof next === "function" ? (next as (prev: T) => T)(ref.current) : next
      ref.current = v
      writeStored(key, v, area)
      setValue(v)
    },
    [key, area],
  )
  return [value, set] as const
}
