// Кто вошёл в «Резерв+» — для боковой панели и палитры. Сам вход хранит сервер (cookie сессии), см. AuthGate.

import { createContext, useContext } from "react"

/** Почему показан экран входа. */
export type SignedOutReason = "start" | "expired" | "logout" | "other-tab"

export type AuthCtx = {
  /** null — сервер без входа (старая версия): выходить некуда. */
  username: string | null
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthCtx>({ username: null, logout: async () => {} })

export const useAuth = () => useContext(AuthContext)
