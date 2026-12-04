import "@fontsource-variable/inter"
import "./index.css"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { Toaster } from "sonner"

import App from "./App"
import { ManagerProvider } from "./lib/manager"
import { ThemeProvider, useTheme } from "./lib/theme"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: true, staleTime: 1000 },
    mutations: { retry: false },
  },
})

function ThemedToaster() {
  const { theme } = useTheme()
  return <Toaster theme={theme} richColors closeButton position="top-center" toastOptions={{ duration: 4500 }} />
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ManagerProvider>
          <App />
          <ThemedToaster />
        </ManagerProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
)
