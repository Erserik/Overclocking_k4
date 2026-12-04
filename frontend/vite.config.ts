/// <reference types="vitest/config" />
import { fileURLToPath, URL } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

// Бэкенд (Django) слушает 127.0.0.1:8010 (порт 8000 занят другим проектом); в dev-режиме фронт ходит на /api через прокси,
// поэтому CORS не нужен. Адрес можно переопределить: API_TARGET=http://host:port npm run dev
const apiTarget = process.env.API_TARGET ?? "http://127.0.0.1:8010"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    port: 5180,
    strictPort: true,
    proxy: { "/api": { target: apiTarget, changeOrigin: true } },
  },
  build: {
    // одна страница без ленивой загрузки: ~185 кБ gzip — для рабочего места это нормально
    chunkSizeWarningLimit: 800,
  },
  preview: {
    proxy: { "/api": { target: apiTarget, changeOrigin: true } },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
})
