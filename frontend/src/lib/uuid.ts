// Ключи повтора. crypto.randomUUID есть только в защищённом контексте (https или localhost):
// если приложение открыто по http с IP в локальной сети, собираем UUID v4 из crypto.getRandomValues.

export function uuid(): string {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === "function") {
    try {
      return c.randomUUID()
    } catch {
      // незащищённый контекст — ниже запасной путь
    }
  }
  const b = new Uint8Array(16)
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(b)
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Короткий читаемый ключ операции: «E-7K2Q9F» (выдача), «C-…» (отмена). Уникален в пределах заказа. */
export function opId(prefix: "E" | "C"): string {
  return `${prefix}-${uuid().replace(/-/g, "").slice(0, 6).toUpperCase()}`
}
