// Форматирование для экранов: деньги, штуки, время, знаки изменений.

const intFmt = new Intl.NumberFormat("ru-RU")

/** 5200 → «5 200 тг» */
export function money(n: number): string {
  return `${intFmt.format(n)} тг`
}

export function int(n: number): string {
  return intFmt.format(n)
}

/** +3 / −2 / 0 — со знаком «минус», а не дефисом */
export function signed(n: number): string {
  if (n > 0) return `+${intFmt.format(n)}`
  if (n < 0) return `−${intFmt.format(-n)}`
  return "0"
}

export function plural(n: number, [one, few, many]: [string, string, string]): string {
  const a = Math.abs(n) % 100
  const b = a % 10
  if (a > 10 && a < 20) return many
  if (b === 1) return one
  if (b >= 2 && b <= 4) return few
  return many
}

export function units(n: number): string {
  return `${intFmt.format(n)} шт.`
}

const timeFmt = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
const dateTimeFmt = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})

export function time(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : timeFmt.format(d)
}

export function dateTime(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : dateTimeFmt.format(d)
}

/** Длинный ключ для показа: «9b1c2d3e…» */
export function shortKey(key: string, len = 8): string {
  if (!key) return "—"
  return key.length > len + 1 ? `${key.slice(0, len)}…` : key
}
