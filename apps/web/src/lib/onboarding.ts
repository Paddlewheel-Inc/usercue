import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, unwrap } from "./api";

export function useFinishOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.onboarding.done.$post()),
    onMutate: () => {
      qc.setQueryData(["me"], (current: { onboarding?: boolean } | undefined) =>
        current ? { ...current, onboarding: false } : current,
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

const GUIDE_KEY = "usercue-guide-dismissed";

export function guideDismissed() {
  try {
    return localStorage.getItem(GUIDE_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissGuide() {
  try {
    localStorage.setItem(GUIDE_KEY, "1");
  } catch {}
}
