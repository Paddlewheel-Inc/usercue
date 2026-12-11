import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@fontsource-variable/geist";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Pwa } from "./components/Pwa";
import { ToastProvider } from "./components/ui";
import { isMaintenanceError } from "./lib/api";
import { applyTheme, getTheme } from "./lib/theme";
import { isEmbedded } from "./lib/visitor";
import "./styles.css";

applyTheme(getTheme());

const checkMaintenance = (error: Error) => {
  if (isMaintenanceError(error)) void queryClient.invalidateQueries({ queryKey: ["me"] });
};

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: checkMaintenance }),
  mutationCache: new MutationCache({ onError: checkMaintenance }),
  defaultOptions: { queries: { staleTime: 15_000, retry: false, refetchOnWindowFocus: false } },
});

const framed = window.self !== window.top || isEmbedded();
const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <App />
        {!framed && <Pwa />}
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);
