import { describe, expect, it } from "vitest"

import { CHECKS, CheckContext, runCheck, type CheckDef } from "./juryChecks"

const def = (run: CheckDef["run"]): CheckDef => ({ id: 99, title: "тест", task: "тест", resets: false, run })

describe("проверки жюри — сам прогонщик честно сообщает о несовпадении", () => {
  it("все строки совпали → пройдено", async () => {
    const r = await runCheck(def(async (c) => c.expect("сумма", "5 200 тг", "5 200 тг")))
    expect(r.status).toBe("passed")
    expect(r.rows).toEqual([{ label: "сумма", expected: "5 200 тг", actual: "5 200 тг", ok: true }])
  })

  it("одна строка не совпала → не пройдено, остальные строки сохранены", async () => {
    const r = await runCheck(
      def(async (c) => {
        c.expect("доступно N1 · P1", "2 · 1", "2 · 1")
        c.expect("на складе N1 · P1 · F1", "5 · 1 · 1", "5 · 0 · 1")
      }),
    )
    expect(r.status).toBe("failed")
    expect(r.rows.map((x) => x.ok)).toEqual([true, false])
  })

  it("явный признак ok важнее сравнения строк (например, «тот же ID»)", async () => {
    const r = await runCheck(def(async (c) => c.expect("тот же ID", "200 replayed · ID 1", "200 replayed · ID 1", false)))
    expect(r.status).toBe("failed")
  })

  it("исключение по пути (нет связи) → ошибка, строки до сбоя видны", async () => {
    const r = await runCheck(
      def(async (c) => {
        c.expect("старт", "5 · 3 · 2", "5 · 3 · 2")
        throw new Error("Нет связи с сервером")
      }),
    )
    expect(r.status).toBe("error")
    expect(r.error).toBe("Нет связи с сервером")
    expect(r.rows).toHaveLength(1)
  })

  it("прогон без единой строки не считается пройденным", async () => {
    const r = await runCheck(def(async () => {}))
    expect(r.status).toBe("failed")
  })

  it("ключи одного прогона уникальны и не совпадают между прогонами", () => {
    const a = new CheckContext()
    const b = new CheckContext()
    expect(a.key("x")).not.toBe(a.key("y"))
    expect(a.key("x")).not.toBe(b.key("x"))
  })

  it("семь проверок из задания, сброс склада — у всех, кроме сверки", () => {
    expect(CHECKS.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(CHECKS.filter((c) => !c.resets).map((c) => c.id)).toEqual([7])
  })
})
