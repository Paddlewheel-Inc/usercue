import { type FormEvent, useState } from "react";
import { copyText } from "../lib/clipboard";
import { useMe } from "../lib/queries";
import {
  useDisableTwoFactor,
  useEnableTwoFactor,
  useNewRecoveryCodes,
  useStartTwoFactor,
  useTwoFactor,
} from "../lib/securityQueries";
import { QrCode } from "./QrCode";
import { CopyField, ErrorText, useToast } from "./ui";

function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join("\n");
  const toast = useToast();
  async function copyCodes() {
    if (await copyText(text)) toast({ message: "Recovery codes copied." });
    else toast({ message: "Couldn't copy the codes. Download them instead.", tone: "error" });
  }
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-hover/60 px-4 py-3">
      <p className="text-[13px] font-medium">Save your recovery codes</p>
      <p className="text-[12px] text-muted">
        Each code works once if you lose your phone. This is the only time they are shown.
      </p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono text-[13px]">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost h-8" onClick={() => void copyCodes()}>
          Copy codes
        </button>
        <a
          className="btn-ghost h-8"
          download="recovery-codes.txt"
          href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${text}\n`)}`}
        >
          Download
        </a>
        <button type="button" className="btn-primary h-8" onClick={onDone}>
          I saved them
        </button>
      </div>
    </div>
  );
}

function CodeForm({
  label,
  action,
  busy,
  error,
  onSubmit,
  onCancel,
}: {
  label: string;
  action: string;
  busy: boolean;
  error: Error | null;
  onSubmit: (code: string) => void;
  onCancel?: () => void;
}) {
  const [code, setCode] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit(code.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">{label}</span>
        <input
          className="input font-mono tracking-widest"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          autoComplete="one-time-code"
          placeholder="123456"
          maxLength={20}
          required
        />
      </label>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy || code.trim().length < 6}>
          {action}
        </button>
        {onCancel && (
          <button type="button" className="btn-quiet" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

export function TwoFactorSettings() {
  const { data: me } = useMe();
  const { data } = useTwoFactor(Boolean(me?.user));
  const start = useStartTwoFactor();
  const enable = useEnableTwoFactor();
  const disable = useDisableTwoFactor();
  const regenerate = useNewRecoveryCodes();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [mode, setMode] = useState<"idle" | "off" | "codes">("idle");

  if (!me?.user || !data) return null;
  const required = me.user.twoFactorRequired;

  return (
    <section id="two-factor" className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Two-factor sign-in</h2>
        <p className="mt-1 text-[12px] text-muted">
          Ask for a code from an authenticator app after your password.
        </p>
      </div>

      {required && (
        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-[12px] leading-5">
          This workspace requires two-factor for staff. Turn it on to open the dashboard.
        </p>
      )}

      {codes ? (
        <RecoveryCodes
          codes={codes}
          onDone={() => {
            setCodes(null);
            setMode("idle");
            start.reset();
          }}
        />
      ) : !data.available ? (
        <p className="text-[12px] text-muted">Set a password above to use two-factor.</p>
      ) : data.enabled ? (
        <div className="flex flex-col gap-3">
          <p className="text-[13px]">
            Two-factor is on. {data.recoveryCodesLeft} recovery{" "}
            {data.recoveryCodesLeft === 1 ? "code" : "codes"} left.
          </p>
          {mode === "idle" && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost" onClick={() => setMode("codes")}>
                New recovery codes
              </button>
              <button
                type="button"
                className="btn-quiet bg-rose-500/10 text-rose-500 hover:bg-rose-500/15"
                onClick={() => setMode("off")}
              >
                Turn off
              </button>
            </div>
          )}
          {mode === "codes" && (
            <CodeForm
              label="Code from your app"
              action="Create new codes"
              busy={regenerate.isPending}
              error={regenerate.error}
              onSubmit={(code) =>
                regenerate.mutate(code, { onSuccess: (result) => setCodes(result.recoveryCodes) })
              }
              onCancel={() => setMode("idle")}
            />
          )}
          {mode === "off" && (
            <CodeForm
              label="Code from your app or a recovery code"
              action="Turn off two-factor"
              busy={disable.isPending}
              error={disable.error}
              onSubmit={(code) => disable.mutate(code, { onSuccess: () => setMode("idle") })}
              onCancel={() => setMode("idle")}
            />
          )}
        </div>
      ) : start.data ? (
        <div className="flex flex-col gap-3">
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-[12px] text-muted">
            <li>Open your authenticator app and add an account.</li>
            <li>Scan this code, enter the key, or open the link on the phone that has the app.</li>
            <li>Type the 6-digit code it shows.</li>
          </ol>
          <QrCode value={start.data.uri} label="Two-factor setup QR code" />
          <CopyField label="Setup key" value={start.data.secret} />
          <a href={start.data.uri} className="w-fit px-1 text-[12px] text-accent-text underline">
            Open in authenticator app
          </a>
          <CodeForm
            label="Code from your app"
            action="Turn on"
            busy={enable.isPending}
            error={enable.error}
            onSubmit={(code) =>
              enable.mutate(code, { onSuccess: (result) => setCodes(result.recoveryCodes) })
            }
            onCancel={() => start.reset()}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="btn-ghost w-fit"
            disabled={start.isPending}
            onClick={() => start.mutate()}
          >
            Set up two-factor
          </button>
          <ErrorText error={start.error} />
        </div>
      )}
    </section>
  );
}
