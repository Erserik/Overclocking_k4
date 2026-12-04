#!/usr/bin/env node
// Снимки экранов «Резерв+» для слайдов и PDF презентации — headless Chrome по протоколу DevTools,
// без сторонних пакетов (Node ≥ 22: fetch и WebSocket встроены).
//
// ⚠️ Сценарий очищает склад и создаёт заказы — запускайте на локальном стенде с отдельной базой, не на сайте:
//   cd backend && RESERVE_DB=/tmp/slides.sqlite3 python manage.py migrate
//   cd backend && RESERVE_DB=/tmp/slides.sqlite3 python manage.py setlogin demo   # учётка стенда (пароль спросит)
//   cd backend && RESERVE_DB=/tmp/slides.sqlite3 python manage.py runserver 127.0.0.1:8011
//   cd frontend && API_TARGET=http://127.0.0.1:8011 npx vite --port 5181 --bypass-lock
//   APP_USER=demo APP_PASSWORD=… node docs/slides/shoot.mjs   # снимки → docs/slides/img/*.png, затем PDF
//   node docs/slides/shoot.mjs --pdf-only   # только PDF из docs/slides.html
//   node docs/slides/shoot.mjs --shots-only # только снимки
// Переменные: APP_URL (по умолчанию http://localhost:5181), APP_USER и APP_PASSWORD (вход на стенд; сервер без входа —
// не нужны), CHROME (путь к Chrome), PREVIEW_DIR (снимки слайдов).

import { spawn } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const DOCS = resolve(HERE, "..")
const IMG = join(HERE, "img")
const APP = (process.env.APP_URL ?? "http://localhost:5181").replace(/\/$/, "")
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
const PORT = Number(process.env.CDP_PORT ?? 9333)
const PDF_ONLY = process.argv.includes("--pdf-only")
const SHOTS_ONLY = process.argv.includes("--shots-only")
const PREVIEW = process.env.PREVIEW_DIR
const USER = process.env.APP_USER
const PASSWORD = process.env.APP_PASSWORD

if (!PDF_ONLY && /overclocking\.kz/.test(APP)) {
  console.error("Сценарий очищает склад и создаёт заказы — на рабочем сайте не запускаю. Нужен локальный стенд (APP_URL).")
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── Chrome и протокол DevTools ───────────────────────────────────────────────────────────────────────────────

const profile = join(tmpdir(), `reserve-slides-${process.pid}`)
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--hide-scrollbars",
    "--mute-audio",
    "about:blank",
  ],
  { stdio: "ignore" },
)

async function pageTarget() {
  // Первый запуск с новым профилем бывает долгим — ждём до 40 с
  for (let i = 0; i < 400; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
      const t = list.find((x) => x.type === "page")
      if (t) return t
      // Новый headless не всегда открывает страницу из командной строки — создаём сами
      const created = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })
      if (created.ok) return await created.json()
    } catch {
      // Chrome ещё стартует
    }
    await sleep(100)
  }
  throw new Error("Chrome не поднялся")
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data)
      const p = m.id && this.pending.get(m.id)
      if (!p) return
      this.pending.delete(m.id)
      if (m.error) p.reject(new Error(`${m.error.message}`))
      else p.resolve(m.result)
    })
  }
  send(method, params = {}) {
    const id = ++this.seq
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
}

const target = await pageTarget()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((ok, fail) => {
  ws.addEventListener("open", ok, { once: true })
  ws.addEventListener("error", fail, { once: true })
})
const cdp = new Cdp(ws)
await cdp.send("Page.enable")
await cdp.send("Runtime.enable")

async function viewport(width, height, scale = 2) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false })
}

// Помощники внутри страницы: поиск по тексту, ожидание, ввод в управляемое поле React
const H = `
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const norm = (t) => (t || "").replace(/\\s+/g, " ").trim();
const byText = (sel, text) => $$(sel).find((el) => norm(el.textContent).includes(text));
const waitFor = async (fn, ms = 10000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error("не дождался: " + fn.toString().slice(0, 140));
};
const click = async (sel, text) => { const el = await waitFor(() => byText(sel, text)); el.click(); return el; };
const setInput = (el, value) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};
`

async function ev(body) {
  const expression = `(async () => { ${H}\n${body} })()`
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}

async function waitLoad() {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await ev(`return document.readyState`)) === "complete") return
    } catch {
      // документ ещё меняется
    }
    await sleep(100)
  }
}

/** Полная загрузка экрана (новый query — всегда перезагрузка, а не смена хэша). */
async function open(hash, title) {
  await cdp.send("Page.navigate", { url: `${APP}/?r=${Date.now()}#/${hash}` })
  await waitLoad()
  if (title) await ev(`await waitFor(() => byText("main h1", ${JSON.stringify(title)})); return true`)
  await sleep(400)
}

/** Смена экрана внутри приложения (без перезагрузки). */
async function go(hash, title) {
  await ev(`location.hash = ${JSON.stringify("/" + hash)}; return true`)
  if (title) await ev(`await waitFor(() => byText("main h1", ${JSON.stringify(title)})); return true`)
  await sleep(500)
}

/** Всплывающие сообщения на снимке: показать или спрятать (стилем, не трогая DOM приложения). */
async function toasts(visible) {
  await ev(`
    let st = document.getElementById("shot-style");
    if (!st) { st = document.createElement("style"); st.id = "shot-style"; document.head.appendChild(st); }
    st.textContent = ${visible ? '""' : '"[data-sonner-toaster]{visibility:hidden!important}"'};
    return true`)
}

async function shot(name, clip) {
  const params = { format: "png" }
  if (clip) params.clip = { ...clip, scale: 1 }
  const { data } = await cdp.send("Page.captureScreenshot", params)
  writeFileSync(join(IMG, `${name}.png`), Buffer.from(data, "base64"))
  console.log("снимок", name)
}

/** Прямоугольник элемента (по селектору и тексту) с полями — для вырезки куска экрана. */
async function rectOf(sel, text, pad = 12, until) {
  return ev(`
    const el = await waitFor(() => byText(${JSON.stringify(sel)}, ${JSON.stringify(text)}));
    let r = el.getBoundingClientRect();
    ${until ? `const end = byText(${JSON.stringify(until[0])}, ${JSON.stringify(until[1])}); if (end) { const e = end.getBoundingClientRect(); r = { x: Math.min(r.x, e.x), y: r.y, width: Math.max(r.right, e.right) - Math.min(r.x, e.x), height: e.bottom - r.y }; }` : ""}
    return { x: Math.max(0, r.x - ${pad}), y: Math.max(0, r.y - ${pad}), width: r.width + ${pad * 2}, height: r.height + ${pad * 2} };
  `)
}

/** Запрос к API из открытой страницы: с её cookie сессии и токеном CSRF — как у самого приложения. */
async function api(path, body) {
  const init =
    body === undefined
      ? "{}"
      : `{ method: "POST", headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRFToken": csrf } : {}) }, body: ${JSON.stringify(JSON.stringify(body))} }`
  return ev(`
    const m = document.cookie.match(/(?:^|; )csrftoken=([^;]*)/);
    const csrf = m ? decodeURIComponent(m[1]) : null;
    const r = await fetch(${JSON.stringify(`/api${path}`)}, ${init});
    const text = await r.text();
    try { return JSON.parse(text) } catch { return text }`)
}

/** Вход на стенд из страницы (cookie сессии остаётся в браузере). Сервер без входа (404) — пропускаем. */
async function signIn() {
  const status = await ev(`return (await fetch("/api/auth/me/")).status`)
  if (status !== 401) return
  if (!USER || !PASSWORD) throw new Error("Стенд требует вход: задайте APP_USER и APP_PASSWORD (учётка — manage.py setlogin <логин>)")
  const res = await ev(`
    const r = await fetch("/api/auth/login/", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: ${JSON.stringify(USER)}, password: ${JSON.stringify(PASSWORD)} }) });
    return r.status`)
  if (res !== 200) throw new Error(`Вход на стенд не удался: HTTP ${res}`)
  console.log("вход на стенд:", USER)
}

// ── Сценарий снимков: история из задания ───────────────────────────────────────────────────────────────────

async function scenes() {
  mkdirSync(IMG, { recursive: true })
  await viewport(1440, 900)

  // Вкладка: светлая тема, «Менеджер 1», без звука и старых уведомлений
  await cdp.send("Page.navigate", { url: `${APP}/#/stock` })
  await waitLoad()
  await ev(`
    localStorage.setItem("reserve:theme", JSON.stringify("light"));
    localStorage.removeItem("reserve:notif-muted");
    sessionStorage.clear();
    sessionStorage.setItem("reserve:manager", JSON.stringify("Менеджер 1"));
    return true`)
  await signIn()

  // 1. Заказ X и частичная выдача E1 с повтором
  await api("/reset/", {})
  await api("/orders/", { lines: [{ sku: "N1", qty: 3 }, { sku: "P1", qty: 2 }], key: crypto.randomUUID(), session: "Менеджер 1" })
  await open("orders", "Заказы")
  await ev(`
    await click("button", "Выдать частично");
    setInput(await waitFor(() => document.getElementById("op-id")), "E1");
    setInput(await waitFor(() => document.querySelector('input[aria-label="Выдать N1"]')), "1");
    setInput(document.querySelector('input[aria-label="Выдать P1"]'), "1");
    await new Promise((r) => setTimeout(r, 200));
    document.querySelector('[role=dialog] button[type=submit]').click();
    await waitFor(() => !document.querySelector("[role=dialog]"));
    await click("button", "Повторить запрос");
    await waitFor(() => byText("[data-sonner-toast]", "склад не изменился"));
    return true`)
  await sleep(500)
  await shot("orders")
  await toasts(false)
  await shot("orders-card", await rectOf("article", "Последняя операция", 6))

  // 2. Склад: выдано · в резерве · доступно
  await go("stock", "Склад")
  await sleep(800)
  await shot("stock")
  await shot("stock-table", await rectOf("main section", "Единицы", 6))

  // 3. Жизнь товара N1
  await go("journal?tab=life&sku=N1", "Журнал")
  await ev(`await waitFor(() => byText("h2", "Хронология")); return true`)
  await sleep(500)
  await shot("life")

  // 4. Менеджер 2 пробует Y = 1 × F1 + 2 × P1 — дефицит
  await ev(`
    sessionStorage.setItem("reserve:manager", JSON.stringify("Менеджер 2"));
    sessionStorage.setItem("reserve:draft", JSON.stringify({
      key: crypto.randomUUID(),
      rows: [{ id: "r1", sku: "F1", qty: "1", lastQty: 1 }, { id: "r2", sku: "P1", qty: "2", lastQty: 2 }],
      phase: "editing", sent: null, order: null, outcome: null, serverFields: {},
    }));
    return true`)
  await open("order", "Новый заказ")
  await ev(`await click("button", "Подтвердить заказ"); await waitFor(() => byText("div", "Не хватает товара — ничего не зарезервировано")); return true`)
  await sleep(700)
  await toasts(false)
  await shot("deficit")
  await shot("deficit-card", await rectOf("div.rounded-lg.border", "Не хватает товара — ничего не зарезервировано", 6))

  // 5. Вкладка «Менеджер 1» получает уведомления о действиях «Менеджера 2»
  await ev(`
    sessionStorage.setItem("reserve:manager", JSON.stringify("Менеджер 1"));
    sessionStorage.removeItem("reserve:notifications");
    return true`)
  await open("stock", "Склад")
  await toasts(true)
  await sleep(3000)
  await api("/orders/", { lines: [{ sku: "F1", qty: 2 }], key: crypto.randomUUID(), session: "Менеджер 2" })
  await api("/orders/", { lines: [{ sku: "P1", qty: 2 }], key: crypto.randomUUID(), session: "Менеджер 2" })
  await ev(`await waitFor(() => byText("[data-sonner-toast]", "Менеджер 2 зарезервировал"), 9000); return true`)
  await ev(`(await waitFor(() => document.querySelector('aside button[aria-label^="Уведомления"]'))).click(); await waitFor(() => byText("[data-radix-popper-content-wrapper]", "Уведомления")); return true`)
  await sleep(700)
  await shot("notify")
  await shot("notify-pop", await rectOf("[data-radix-popper-content-wrapper]", "Уведомления", 2))

  // 6. Арена, режим B, общий сигнал — двойная продажа
  await viewport(1440, 1700)
  await open("arena", "Арена двух менеджеров")
  await toasts(false)
  await ev(`
    await click("button[role=radio]", "B");
    await click("button[role=radio]", "Общий сигнал");
    await click("button", "Старт!");
    await waitFor(() => byText("p", "Двойная продажа"));
    return true`)
  await sleep(800)
  await shot("arena-b")
  await shot("arena-b-log", await rectOf("section", "Кто что прочитал и записал", 4))

  // 7. Режим C — ровно один, потерянный ответ возвращает тот же ID
  await ev(`
    await click("button[role=radio]", "C");
    await click("button", "Старт!");
    await waitFor(() => byText("b", "Успешен ровно один заказ"));
    await click("button", "Потерять ответ и повторить");
    await waitFor(() => byText("li", "ID тот же"));
    return true`)
  await sleep(800)
  await shot("arena-c")
  await shot("arena-c-log", await rectOf("section", "Кто что прочитал и записал", 4))

  // 8. Проверки жюри — 7 из 7
  await viewport(1440, 900)
  await open("checks", "Проверки жюри")
  await toasts(false)
  await ev(`
    await click("button", "Прогнать всё");
    const dlg = await waitFor(() => document.querySelector("[role=alertdialog]"));
    byText("[role=alertdialog] button", "Прогнать").click();
    await waitFor(() => byText("p", "7 из 7 проверок пройдено"), 30000);
    return true`)
  await sleep(800)
  await shot("checks")

  // 9. Эксперимент A/B/C и сбой B
  await viewport(1440, 1500)
  await open("experiment", "Эксперимент A/B/C")
  await toasts(false)
  await ev(`await waitFor(() => byText("h2", "Сбой в режиме B")); return true`)
  await sleep(600)
  await shot("experiment")
  await shot("experiment-cards", await rectOf("main section", "корректных прогонов", 8, ["main section", "Целостная запись"]))
  await shot("experiment-fail", await rectOf("section", "Сбой в режиме B", 4))
}

// ── PDF презентации ─────────────────────────────────────────────────────────────────────────────────────────

async function pdf() {
  await viewport(1280, 720, 1)
  await cdp.send("Page.navigate", { url: pathToFileURL(join(DOCS, "slides.html")).href })
  await waitLoad()
  await ev(`await document.fonts.ready; await Promise.all([...document.images].map((i) => i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))); return true`)
  const { data } = await cdp.send("Page.printToPDF", {
    printBackground: true,
    preferCSSPageSize: true,
    marginTop: 0,
    marginBottom: 0,
    marginLeft: 0,
    marginRight: 0,
  })
  writeFileSync(join(DOCS, "presentation.pdf"), Buffer.from(data, "base64"))
  console.log("PDF", join(DOCS, "presentation.pdf"))

  if (PREVIEW) {
    mkdirSync(PREVIEW, { recursive: true })
    const rects = await ev(`return [...document.querySelectorAll(".slide")].map((s) => { const r = s.getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; })`)
    for (const [i, r] of rects.entries()) {
      const { data: png } = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { ...r, scale: 1 } })
      writeFileSync(join(PREVIEW, `slide-${i + 1}.png`), Buffer.from(png, "base64"))
    }
    console.log("превью слайдов", PREVIEW)
  }
}

try {
  if (!PDF_ONLY) await scenes()
  if (!SHOTS_ONLY) await pdf()
} finally {
  ws.close()
  chrome.kill()
  await sleep(300)
  rmSync(profile, { recursive: true, force: true })
}
