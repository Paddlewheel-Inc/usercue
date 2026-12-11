import { useEffect } from "react";
import { probeHostedAvailability } from "./api";
import { hostedAvailabilityURL } from "./hostedAvailability";

export function useHostedAvailability(failed: boolean, ready: boolean) {
  useEffect(() => {
    if (ready) {
      const current = new URL(window.location.href);
      if (current.searchParams.get("__usercue_status") === "1") {
        current.searchParams.delete("__usercue_status");
        window.history.replaceState(window.history.state, "", current);
      }
    }
    if (!failed) return;
    let cancelled = false;
    let attempts = 0;
    let timer: number | undefined;
    let controller: AbortController;
    async function check() {
      controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3000);
      attempts += 1;
      try {
        const response = await probeHostedAvailability(controller.signal);
        const target = hostedAvailabilityURL(new URL(window.location.href), response);
        if (!cancelled && target) {
          window.location.replace(target.href);
          return;
        }
      } catch {
      } finally {
        window.clearTimeout(timeout);
      }
      if (!cancelled && attempts < 3) timer = window.setTimeout(check, 3000);
    }
    void check();
    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [failed, ready]);
}
