// Экран входа — по образцу входа AsiaPan (тот же каркас: панель бренда слева, форма справа), в цветах МУИТ:
// бордовый вместо бирюзового, золото вместо мятного. Вход проверяет сервер (cookie сессии) — форма только
// отправляет логин и пароль.

import { ArrowRight, Eye, EyeOff, PackageCheck, Repeat, Shield, Users } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"

import { Logo, ThemeToggle } from "@/components/shared/AppSidebar"
import { ApiError, login } from "@/lib/api"
import { loginErrorMessage } from "@/lib/auth"
import type { SignedOutReason } from "@/lib/authContext"
import { readStored, writeStored } from "@/lib/storage"
import { cn } from "@/lib/utils"

const LAST_LOGIN = "reserve:last-login"

const FEATURES = [
  { icon: PackageCheck, label: "Резерв всего заказа разом — или ничего" },
  { icon: Users, label: "Два менеджера — ни одной двойной продажи" },
  { icon: Repeat, label: "Повтор запроса без второго списания" },
]

const REASON: Record<SignedOutReason, { text: string; warn: boolean } | null> = {
  start: null,
  expired: { text: "Сессия закончилась — войдите снова. Черновик заказа в этой вкладке сохранён.", warn: true },
  logout: { text: "Вы вышли из «Резерв+».", warn: false },
  "other-tab": { text: "Вы вышли в другой вкладке.", warn: false },
}

const PANEL_STYLE = { background: "linear-gradient(155deg, #a42421 0%, #7f1b19 42%, #3a0c0b 100%)" }
const GRID_STYLE = {
  backgroundImage:
    "linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)",
  backgroundSize: "34px 34px",
  maskImage: "radial-gradient(circle at 40% 35%, black 0%, transparent 80%)",
}
const INPUT_CLASS =
  "h-12 w-full rounded-xl border border-input bg-card px-4 text-sm text-foreground shadow-sm outline-none transition-all placeholder:text-muted-foreground/70 focus:border-primary focus:ring-4 focus:ring-primary/15 aria-invalid:border-destructive aria-invalid:focus:ring-destructive/15"
const SUBMIT_CLASS =
  "group relative flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-xl text-sm font-bold text-white shadow-lg shadow-[#a42421]/25 transition-all outline-none hover:shadow-xl hover:shadow-[#a42421]/30 focus-visible:ring-4 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50"
const SUBMIT_STYLE = { background: "linear-gradient(110deg, #b32a26 0%, #a42421 55%, #7d1917 100%)" }

/** Пока сервер отвечает, кто вошёл: знак проявляется, только если ответ задержался. */
export function AuthSplash() {
  return (
    <div role="status" aria-label="Проверяем вход" className="flex min-h-dvh items-center justify-center bg-background">
      <Logo className="splash-in size-12 rounded-2xl text-lg" />
    </div>
  )
}

/** Панель бренда слева (на широком экране) — как у AsiaPan: глубокий градиент, свечения, сетка, знак и три свойства. */
function BrandPanel() {
  return (
    <div className="relative hidden w-1/2 shrink-0 flex-col justify-between overflow-hidden lg:flex">
      <div className="absolute inset-0" style={PANEL_STYLE} />
      <div className="login-glow pointer-events-none absolute -top-32 -right-24 size-[520px] rounded-full bg-[#ff5a4d]/20 blur-[130px]" />
      <div className="login-glow-slow pointer-events-none absolute -bottom-40 -left-32 size-[460px] rounded-full bg-[#e8b64b]/10 blur-[120px]" />
      <div className="pointer-events-none absolute inset-0 opacity-[0.05]" style={GRID_STYLE} />
      <div className="pointer-events-none absolute inset-0 bg-linear-to-t from-black/30 via-transparent to-black/10" />

      <div className="login-rise relative z-10 flex items-center gap-3 px-14 pt-12">
        <div className="flex size-11 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-[15px] font-extrabold text-white backdrop-blur-sm">
          Р+
        </div>
        <span className="text-lg font-semibold tracking-tight text-white">Резерв+</span>
      </div>

      <div className="relative z-10 px-14">
        <div
          aria-hidden
          className="login-rise mb-7 flex size-20 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.07] text-[30px] font-extrabold text-white shadow-[0_8px_40px_-12px_rgba(0,0,0,.6)] backdrop-blur-sm"
          style={{ animationDelay: "0.05s" }}
        >
          Р<span className="text-[#f0c766]">+</span>
        </div>
        <h1 className="login-rise max-w-md text-[2.6rem] leading-[1.08] font-bold tracking-tight text-white" style={{ animationDelay: "0.12s" }}>
          Резерв<span className="bg-linear-to-r from-[#f6d98c] to-[#e8b64b] bg-clip-text text-transparent">+</span>
        </h1>
        <p className="login-rise mt-5 max-w-sm text-[0.95rem] leading-relaxed text-white/60" style={{ animationDelay: "0.18s" }}>
          Резерв товара под заказы: подтверждение, выдача и отмена — без двойной продажи.
        </p>

        <ul className="mt-10 space-y-3">
          {FEATURES.map((f, i) => (
            <li key={f.label} className="login-rise flex items-center gap-3.5" style={{ animationDelay: `${0.24 + i * 0.07}s` }}>
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.06] text-[#f0c766]">
                <f.icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="text-sm font-medium text-white/80">{f.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="login-fade relative z-10 flex items-center justify-between px-14 pb-10 text-xs text-white/40">
        <span>© {new Date().getFullYear()} Резерв+</span>
        <span>Склад · заказы · резерв</span>
      </div>
    </div>
  )
}

type FormError = { text: string; fields: boolean }

export function LoginPage({ reason, onSignedIn }: { reason: SignedOutReason; onSignedIn: (username: string) => void }) {
  const [username, setUsername] = useState(() => readStored<string>(LAST_LOGIN, "", "local"))
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [forgot, setForgot] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const userRef = useRef<HTMLInputElement>(null)
  const passRef = useRef<HTMLInputElement>(null)
  const note = REASON[reason]
  const secure = typeof location !== "undefined" && location.protocol === "https:"
  const canSubmit = username.trim().length > 0 && password.length > 0 && !busy

  // Фокус — один раз при открытии экрана: на пароль, если логин уже помним
  const startWithPassword = useRef(username !== "").current
  useEffect(() => {
    document.title = "Вход · Резерв+"
    ;(startWithPassword ? passRef : userRef).current?.focus()
  }, [startWithPassword])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const name = username.trim()
    if (!name || !password) {
      setError({ text: "Введите логин и пароль", fields: true })
      ;(name ? passRef : userRef).current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      const me = await login(name, password)
      writeStored(LAST_LOGIN, name, "local")
      onSignedIn(me?.username || name)
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0
      const message = err instanceof ApiError && typeof err.body?.message === "string" ? err.body.message : undefined
      setError({ text: loginErrorMessage(status, message), fields: status === 400 || status === 401 || status === 403 })
      setBusy(false)
      requestAnimationFrame(() => passRef.current?.select())
    }
  }

  const invalid = error?.fields ? true : undefined
  const describedBy = error ? "login-error" : undefined

  return (
    <div className="flex min-h-dvh bg-background">
      <BrandPanel />

      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-6 sm:p-10 lg:w-1/2 lg:flex-none">
        <div className="pointer-events-none absolute -top-32 right-0 size-[380px] rounded-full bg-primary/[0.06] blur-3xl lg:hidden" />

        <div className="login-rise relative w-full max-w-[384px]">
          {/* Знак на узком экране, где панели бренда нет */}
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <Logo className="size-10" />
            <span className="text-lg font-bold">Резерв+</span>
          </div>

          <div className="mb-4 flex justify-end">
            <ThemeToggle onDark={false} />
          </div>
          <div className="mb-8">
            <h2 className="text-[1.75rem] font-bold tracking-tight">Вход в систему</h2>
            <p className="mt-2 text-sm text-muted-foreground">Доступ для команды и жюри. Логин и пароль — в заявке команды.</p>
          </div>

          <form className="space-y-5" onSubmit={submit} noValidate>
            {note && (
              <div
                role="status"
                className={cn(
                  "rounded-xl border px-4 py-3 text-center text-sm",
                  note.warn ? "border-warning/50 bg-warning/10" : "border-primary/15 bg-primary/5",
                )}
              >
                {note.text}
              </div>
            )}

            <div>
              <label htmlFor="login-username" className="mb-2 block text-sm font-medium">
                Логин
              </label>
              <input
                ref={userRef}
                id="login-username"
                name="username"
                className={INPUT_CLASS}
                placeholder="Имя пользователя"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={describedBy}
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="login-password" className="block text-sm font-medium">
                  Пароль
                </label>
                <button
                  type="button"
                  onClick={() => setForgot((v) => !v)}
                  aria-expanded={forgot}
                  aria-controls="login-forgot"
                  className="rounded text-xs font-semibold text-primary/80 transition-colors outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/30 dark:text-[#f08a84] dark:hover:text-[#f6a7a2]"
                >
                  Забыли пароль?
                </button>
              </div>
              <div className="relative">
                <input
                  ref={passRef}
                  id="login-password"
                  name="password"
                  className={cn(INPUT_CLASS, "pr-12")}
                  placeholder="Введите пароль"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={invalid}
                  aria-describedby={describedBy}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  aria-label={show ? "Скрыть пароль" : "Показать пароль"}
                  aria-pressed={show}
                  title={show ? "Скрыть пароль" : "Показать пароль"}
                  className="absolute top-0 right-0 flex h-full items-center rounded-r-xl px-3.5 text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30"
                >
                  {show ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
                </button>
              </div>
              {forgot && (
                <p id="login-forgot" className="mt-2 text-xs leading-relaxed text-muted-foreground">
                  Логин и пароль выдаёт команда «Резерв+»; для жюри они указаны в заявке. Не подходят — напишите капитану команды.
                </p>
              )}
            </div>

            {error && (
              <div
                id="login-error"
                role="alert"
                className="rounded-xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-center text-sm font-medium text-destructive"
              >
                {error.text}
              </div>
            )}

            <button type="submit" disabled={!canSubmit} className={SUBMIT_CLASS} style={SUBMIT_STYLE}>
              <span className="absolute inset-0 -translate-x-full bg-linear-to-r from-transparent via-white/15 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
              {busy ? (
                "Вход…"
              ) : (
                <>
                  Войти
                  <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          {secure && (
            <div className="mt-8 flex items-center justify-center gap-2 text-muted-foreground/60">
              <Shield className="size-3.5" aria-hidden />
              <p className="text-xs">Защищённое соединение</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
