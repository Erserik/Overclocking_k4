import "@fontsource-variable/inter"
import "./index.css"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"

import App from "./App"
import { AuthGate } from "./components/app/AuthGate"
import { ApiError } from "./lib/api"
import { ManagerProvider } from "./lib/manager"
import { NotificationsProvider } from "./lib/notifications"
import { ThemeProvider, useTheme } from "./lib/theme"

const queryClient = new QueryClient({
  defaultOptions: {
    // «Нужно войти» не повторяем: экран входа уже открыт
    queries: { retry: (n, e) => n < 1 && !(e instanceof ApiError && e.authRequired), refetchOnWindowFocus: true, staleTime: 1000 },
    mutations: { retry: false },
  },
})

function ThemedToaster() {
  const { theme } = useTheme()
  return <Toaster theme={theme} richColors closeButton position="top-right" toastOptions={{ duration: 5000 }} />
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthGate>
          <ManagerProvider>
            <NotificationsProvider>
              <App />
            </NotificationsProvider>
          </ManagerProvider>
        </AuthGate>
        <ThemedToaster />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)
