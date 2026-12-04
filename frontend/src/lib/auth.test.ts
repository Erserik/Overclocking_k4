import { describe, expect, it } from "vitest"

import { isAuthRequired, loginErrorMessage, readCookie } from "./auth"

describe("readCookie", () => {
  it("находит cookie по точному имени и раскодирует значение", () => {
    expect(readCookie("a=1; csrftoken=abc%3D; b=2", "csrftoken")).toBe("abc=")
  })

  it("не путает имя с похожим префиксом", () => {
    expect(readCookie("xcsrftoken=1; csrftoken=2", "csrftoken")).toBe("2")
    expect(readCookie("csrftoken_old=1", "csrftoken")).toBeNull()
  })

  it("пустая строка или нет такой cookie — null", () => {
    expect(readCookie("", "csrftoken")).toBeNull()
    expect(readCookie("a=1", "csrftoken")).toBeNull()
  })

  it("битое кодирование не роняет чтение", () => {
    expect(readCookie("csrftoken=%E0%A4%A", "csrftoken")).toBe("%E0%A4%A")
  })
})

describe("isAuthRequired", () => {
  it("401 — всегда нужно войти", () => {
    expect(isAuthRequired(401, null)).toBe(true)
    expect(isAuthRequired(401, { error: "auth_required" })).toBe(true)
  })

  it("403 от проверки входа — нужно войти", () => {
    expect(isAuthRequired(403, { error: "auth_required" })).toBe(true)
    expect(isAuthRequired(403, { error: "not_authenticated" })).toBe(true)
    expect(isAuthRequired(403, { detail: "Учетные данные не были предоставлены." })).toBe(true)
    expect(isAuthRequired(403, { detail: "Authentication credentials were not provided." })).toBe(true)
    // Нет cookie csrftoken или она устарела — новый вход выдаст свежую
    expect(isAuthRequired(403, { detail: "CSRF Failed: CSRF token missing." })).toBe(true)
    expect(isAuthRequired(403, { error: "csrf" })).toBe(true)
  })

  it("отказы по делу — не про вход", () => {
    expect(isAuthRequired(403, null)).toBe(false)
    expect(isAuthRequired(403, { error: "rejected" })).toBe(false)
    expect(isAuthRequired(409, { error: "deficit" })).toBe(false)
    expect(isAuthRequired(400, { error: "validation" })).toBe(false)
    expect(isAuthRequired(0, null)).toBe(false)
  })
})

describe("loginErrorMessage", () => {
  it("неверные данные", () => {
    expect(loginErrorMessage(400)).toBe("Неверный логин или пароль")
    expect(loginErrorMessage(401)).toBe("Неверный логин или пароль")
    expect(loginErrorMessage(403)).toBe("Неверный логин или пароль")
  })

  it("сообщение сервера при 400 важнее общего", () => {
    expect(loginErrorMessage(400, "Учётная запись отключена")).toBe("Учётная запись отключена")
  })

  it("перебор, сеть, сбой сервера", () => {
    expect(loginErrorMessage(429)).toBe("Слишком много попыток. Подождите минуту и попробуйте снова.")
    expect(loginErrorMessage(0)).toBe("Нет связи с сервером. Проверьте интернет и попробуйте снова.")
    expect(loginErrorMessage(502)).toBe("Сервер не смог проверить вход (ошибка 502). Попробуйте ещё раз.")
    expect(loginErrorMessage(404)).toBe("Вход на сервере не настроен (ошибка 404)")
  })
})
