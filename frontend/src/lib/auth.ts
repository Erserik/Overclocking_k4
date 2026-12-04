// Вход в «Резерв+» — чистые помощники без DOM: чтение cookie, «нужно войти» по ответу сервера, текст ошибки входа.
// Сам вход проверяет сервер (сессия в cookie); экран только показывает форму, пока сервер отвечает «нужно войти».

/** Значение cookie по точному имени (document.cookie: «a=1; b=2»). */
export function readCookie(cookie: string, name: string): string | null {
  for (const part of cookie.split(";")) {
    const eq = part.indexOf("=")
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue
    const raw = part.slice(eq + 1).trim()
    try {
      return decodeURIComponent(raw)
    } catch {
      return raw
    }
  }
  return null
}

type Body = { error?: unknown; detail?: unknown } | null | undefined

/** Сервер не пускает без входа: 401 или 403 от проверки сессии (в том числе устаревшая cookie csrftoken). */
export function isAuthRequired(status: number, body: Body): boolean {
  if (status === 401) return true
  if (status !== 403 || !body) return false
  if (body.error === "auth_required" || body.error === "not_authenticated" || body.error === "csrf") return true
  const detail = typeof body.detail === "string" ? body.detail : ""
  return /учетные данные|учётные данные|credentials|csrf/i.test(detail)
}

/** Почему не удалось войти — для подписи под формой. */
export function loginErrorMessage(status: number, serverMessage?: string): string {
  if (status === 400 && serverMessage) return serverMessage
  if (status === 400 || status === 401 || status === 403) return "Неверный логин или пароль"
  if (status === 429) return "Слишком много попыток. Подождите минуту и попробуйте снова."
  if (status === 0) return "Нет связи с сервером. Проверьте интернет и попробуйте снова."
  if (status >= 500) return `Сервер не смог проверить вход (ошибка ${status}). Попробуйте ещё раз.`
  return `Вход на сервере не настроен (ошибка ${status})`
}
