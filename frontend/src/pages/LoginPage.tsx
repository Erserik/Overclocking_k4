// Экран входа. Вход проверяет сервер (cookie сессии) — форма только отправляет логин и пароль.
// Слева — знак и «полоса единиц», язык всего приложения: каждая штука товара — клетка (выдано, в резерве, доступно).

import { CircleAlert, Eye, EyeOff, Info, Loader2, LogIn } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"

import { Logo, ThemeToggle } from "@/components/shared/AppSidebar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ApiError, login } from "@/lib/api"
import { loginErrorMessage } from "@/lib/auth"
import type { SignedOutReason } from "@/lib/authContext"
import { readStored, writeStored } from "@/lib/storage"
import { cn } from "@/lib/utils"

const LAST_LOGIN = "reserve:last-login"

const REASON: Record<SignedOutReason, { text: string; warn: boolean } | null> = {
  start: null,
  expired: { text: "Сессия закончилась — войдите снова. Черновик заказа в этой вкладке сохранён.", warn: true },
  logout: { text: "Вы вышли из «Резерв+».", warn: false },
  "other-tab": { text: "Вы вышли в другой вкладке.", warn: false },
}

/** Пример из задания: N1 после частичной выдачи E1 — 1 выдана, 2 в резерве, 2 доступны. */
const MOTIF = [
  { label: "выдано", n: 1, cls: "bg-unit-issued unit-hatch" },
  { label: "в резерве", n: 2, cls: "bg-unit-reserved unit-hatch-45" },
  { label: "доступно", n: 2, cls: "bg-unit-available" },
] as const

function UnitMotif() {
  return (
    <figure className="space-y-3" aria-label="Пример: выдано 1, в резерве 2, доступно 2">
      <div aria-hidden className="flex gap-1.5">
        {MOTIF.flatMap((p) => Array.from({ length: p.n }, (_, i) => <span key={`${p.label}-${i}`} className={cn("size-8 rounded-md", p.cls)} />))}
      </div>
      <figcaption aria-hidden className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-sidebar-muted">
        {MOTIF.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <span className={cn("size-3 rounded-[3px]", p.cls)} />
            {p.label}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}

/** Пока сервер отвечает, кто вошёл: знак проявляется, только если ответ задержался. */
export function AuthSplash() {
  return (
    <div role="status" aria-label="Проверяем вход" className="flex min-h-dvh items-center justify-center bg-background">
      <Logo className="splash-in size-12 rounded-2xl text-lg" />
    </div>
  )
}

type FormError = { text: string; fields: boolean }

export function LoginPage({ reason, onSignedIn }: { reason: SignedOutReason; onSignedIn: (username: string) => void }) {
  const [username, setUsername] = useState(() => readStored<string>(LAST_LOGIN, "", "local"))
  const [password, setPassword] = useState("")
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FormError | null>(null)
  const userRef = useRef<HTMLInputElement>(null)
  const passRef = useRef<HTMLInputElement>(null)
  const note = REASON[reason]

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

  return (
    <div className="flex min-h-dvh flex-col bg-background md:flex-row">
      <aside
        className="flex shrink-0 flex-col bg-sidebar px-5 py-4 text-sidebar-foreground md:w-[min(44vw,520px)] md:p-10"
        style={{ paddingTop: "max(env(safe-area-inset-top), 1rem)" }}
      >
        <div className="flex items-center gap-3">
          <Logo />
          <div className="leading-tight">
            <div className="text-[15px] font-bold tracking-tight">Резерв+</div>
            <div className="text-[11px] text-sidebar-muted">резерв товара под заказы</div>
          </div>
        </div>
        <div className="mt-auto hidden space-y-7 md:block">
          <p className="max-w-[20ch] text-[28px] leading-[1.15] font-bold tracking-tight text-balance">
            Резерв встаёт на все позиции заказа сразу{"\u00a0"}— или ни на одну.
          </p>
          <UnitMotif />
        </div>
      </aside>

      <main className="relative flex flex-1 items-start px-5 pt-14 pb-10 sm:px-10 md:items-center md:justify-center md:py-10">
        <ThemeToggle onDark={false} className="absolute top-3 right-3 md:top-5 md:right-5" />
        <form onSubmit={submit} noValidate className="w-full max-w-sm space-y-5">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight">Вход</h1>
            <p className="text-sm text-muted-foreground">Доступ для команды и жюри. Логин и пароль — в заявке команды.</p>
          </div>

          {note && (
            <p
              role="status"
              className={cn(
                "flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm",
                note.warn ? "border-warning/50 bg-warning/10" : "bg-muted/60",
              )}
            >
              <Info className={cn("mt-0.5 size-4 shrink-0", note.warn ? "text-warning-ink" : "text-muted-foreground")} />
              {note.text}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="login-username">Логин</Label>
            <Input
              ref={userRef}
              id="login-username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={error ? "login-error" : undefined}
              className="h-10"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="login-password">Пароль</Label>
            <div className="relative">
              <Input
                ref={passRef}
                id="login-password"
                name="password"
                type={show ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={error ? "login-error" : undefined}
                className="h-10 pr-10"
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? "Скрыть пароль" : "Показать пароль"}
                aria-pressed={show}
                title={show ? "Скрыть пароль" : "Показать пароль"}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/30"
              >
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p id="login-error" role="alert" className="flex items-start gap-2 text-sm font-medium text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {error.text}
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <LogIn />}
            {busy ? "Входим…" : "Войти"}
          </Button>
        </form>
      </main>
    </div>
  )
}
