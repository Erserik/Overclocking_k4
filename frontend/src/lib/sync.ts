// Связь вкладок одного браузера: после любой записи вкладка сообщает остальным, и те сразу
// перечитывают склад и заказы (плюс опрос раз в 3 с — на случай другого браузера или устройства).
// Вход и выход — тем же каналом: вышли в одной вкладке — экран входа во всех.

export type SyncMessage = { type: "changed" } | { type: "reset" } | { type: "auth"; state: "in" | "out" }

const channel: BroadcastChannel | null = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("reserve-plus") : null

export function announce(msg: SyncMessage) {
  try {
    channel?.postMessage(msg)
  } catch {
    // канал закрыт — остальные вкладки догонят опросом
  }
}

export function onAnnounce(cb: (msg: SyncMessage) => void) {
  if (!channel) return () => {}
  const handler = (e: MessageEvent<SyncMessage>) => cb(e.data)
  channel.addEventListener("message", handler)
  return () => channel.removeEventListener("message", handler)
}

const RESET_EVENT = "reserve:reset"

/** «Чистый склад» в этой вкладке — сообщить и себе, и остальным вкладкам. */
export function announceReset() {
  window.dispatchEvent(new Event(RESET_EVENT))
  announce({ type: "reset" })
}

/** Подписка на «Чистый склад» из любой вкладки: черновики и ключи операций после него устаревают. */
export function onReset(cb: () => void) {
  window.addEventListener(RESET_EVENT, cb)
  const off = onAnnounce((m) => {
    if (m.type === "reset") cb()
  })
  return () => {
    window.removeEventListener(RESET_EVENT, cb)
    off()
  }
}
