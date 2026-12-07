import { ApiError } from "./api";

export type StepUpMethod = "code" | "password";

type Listener = (request: { method: StepUpMethod; resolve: (ok: boolean) => void } | null) => void;

let listener: Listener | null = null;

export function onStepUp(next: Listener) {
  listener = next;
  return () => {
    if (listener === next) listener = null;
  };
}

function askToConfirm(method: StepUpMethod): Promise<boolean> {
  if (!listener) return Promise.resolve(false);
  const notify = listener;
  return new Promise((resolve) => {
    notify({
      method,
      resolve: (ok) => {
        notify(null);
        resolve(ok);
      },
    });
  });
}

export async function withStepUp<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== "confirm_required") throw error;
    const method: StepUpMethod = error.method === "code" ? "code" : "password";
    if (!(await askToConfirm(method))) throw error;
    return action();
  }
}
