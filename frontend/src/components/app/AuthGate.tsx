// Ворота входа: пока сервер не подтвердил вход, вместо приложения — экран входа. Проверяет сервер (cookie сессии):
// без неё любой /api/ отвечает 401, и форма появляется снова. Черновики и ключи операций лежат во вкладке и
// переживают повторный вход. Вход и выход доходят до остальных вкладок через тот же канал, что и склад.

import { useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"

import { ApiError, getMe, logout as apiLogout, onAuthRequired } from "@/lib/api"
import { AuthContext, type AuthCtx, type SignedOutReason } from "@/lib/authContext"
import { announce, onAnnounce } from "@/lib/sync"
import { AuthSplash, LoginPage } from "@/pages/LoginPage"

type State =
  | { status: "checking" }
  | { status: "signed-out"; reason: SignedOutReason }
  | { status: "signed-in"; username: string | null }

export function AuthGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const [state, setState] = useState<State>({ status: "checking" })
  const stateRef = useRef(state)
  stateRef.current = state

  const check = useCallback(async () => {
    try {
      const me = await getMe()
      setState({ status: "signed-in", username: me?.username ?? null })
    } catch (e) {
      if (e instanceof ApiError && e.authRequired) {
        setState((s) => (s.status === "signed-out" ? s : { status: "signed-out", reason: "start" }))
      } else {
        // 404 — сервер без входа; сеть или 5xx — пускаем: экран покажет «сервер не отвечает», а 401 вернёт сюда
        setState({ status: "signed-in", username: null })
      }
    }
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  // Любой запрос получил «нужно войти»: сессия закончилась или из неё вышли на другом устройстве
  useEffect(
    () =>
      onAuthRequired(() =>
        setState((s) =>
          s.status === "signed-out" ? s : { status: "signed-out", reason: s.status === "signed-in" && s.username ? "expired" : "start" },
        ),
      ),
    [],
  )

  // Другие вкладки: вышли там — выходим здесь; вошли там — проверяем вход здесь
  useEffect(
    () =>
      onAnnounce((m) => {
        if (m.type !== "auth") return
        if (m.state === "out") {
          if (stateRef.current.status !== "signed-in") return
          qc.clear()
          setState({ status: "signed-out", reason: "other-tab" })
        } else if (stateRef.current.status !== "signed-in") {
          void check()
        }
      }),
    [check, qc],
  )

  const logout = useCallback(async () => {
    try {
      await apiLogout()
    } catch {
      // сессия уже могла закончиться — выходим всё равно
    }
    qc.clear()
    announce({ type: "auth", state: "out" })
    setState({ status: "signed-out", reason: "logout" })
  }, [qc])

  const onSignedIn = useCallback((username: string) => {
    announce({ type: "auth", state: "in" })
    setState({ status: "signed-in", username })
  }, [])

  const username = state.status === "signed-in" ? state.username : null
  const value = useMemo<AuthCtx>(() => ({ username, logout }), [username, logout])

  if (state.status === "checking") return <AuthSplash />
  if (state.status === "signed-out") return <LoginPage reason={state.reason} onSignedIn={onSignedIn} />
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
