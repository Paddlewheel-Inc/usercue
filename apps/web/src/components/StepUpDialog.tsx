import { type FormEvent, useEffect, useRef, useState } from "react";
import { api, unwrap } from "../lib/api";
import { onStepUp, type StepUpMethod } from "../lib/stepUp";
import { ErrorText } from "./ui";

export function StepUpDialog() {
  const [request, setRequest] = useState<{
    method: StepUpMethod;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => onStepUp(setRequest), []);

  useEffect(() => {
    if (request) {
      setValue("");
      setError(null);
      dialog.current?.showModal();
    }
  }, [request]);

  if (!request) return null;
  const code = request.method === "code";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!request) return;
    setBusy(true);
    setError(null);
    try {
      await unwrap(api.auth.confirm.$post({ json: code ? { code: value } : { password: value } }));
      request.resolve(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err
          : new Error("Couldn’t confirm it’s you. Check what you entered and try again."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="step-up-title"
      className="card m-auto w-[min(24rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={() => request.resolve(false)}
    >
      <form onSubmit={submit} className="flex flex-col gap-3">
        <p id="step-up-title" className="text-[13px] font-medium">
          Confirm it&apos;s you
        </p>
        <p className="text-[12px] text-muted">
          {code
            ? "Enter a code from your authenticator app or a recovery code to continue."
            : "Enter your password to continue."}
        </p>
        <input
          className="input h-9"
          type={code ? "text" : "password"}
          inputMode={code ? "numeric" : undefined}
          autoComplete={code ? "one-time-code" : "current-password"}
          placeholder={code ? "123456" : "Password"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required
        />
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn-quiet h-8 px-3"
            onClick={() => request.resolve(false)}
          >
            Cancel
          </button>
          <button type="submit" className="btn-primary h-8 px-4" disabled={busy || !value}>
            Confirm
          </button>
        </div>
      </form>
    </dialog>
  );
}
