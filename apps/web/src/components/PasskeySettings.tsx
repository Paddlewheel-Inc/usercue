import { type FormEvent, useState } from "react";
import { confirmChange } from "../lib/confirmChange";
import { timeAgo } from "../lib/format";
import { useAuthMethods, useMe } from "../lib/queries";
import { useAddPasskey, usePasskeys, useRemovePasskey } from "../lib/securityQueries";
import { passkeysSupported, shownError } from "../lib/webauthn";
import { Key, Trash } from "./icons";
import { ErrorText, useToast } from "./ui";

export function PasskeySettings() {
  const { data: me } = useMe();
  const { data: methods } = useAuthMethods();
  const passkeys = usePasskeys(Boolean(me?.user));
  const { data } = passkeys;
  const add = useAddPasskey();
  const remove = useRemovePasskey();
  const toast = useToast();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  if (!me?.user) return null;
  if (!data) {
    if (!passkeys.isError) return null;
    return (
      <section id="passkeys" className="flex flex-col gap-2">
        <h2 className="text-[13px] font-medium">Passkeys</h2>
        <p className="text-[12px] text-muted">
          Your passkeys couldn&apos;t load. Check your connection, then try again.
        </p>
        <button
          type="button"
          className="btn-ghost w-fit"
          disabled={passkeys.isFetching}
          onClick={() => void passkeys.refetch()}
        >
          {passkeys.isFetching ? "Loading…" : "Try again"}
        </button>
      </section>
    );
  }
  const supported = passkeysSupported();
  const available = methods?.passkeys !== false;

  function submit(e: FormEvent) {
    e.preventDefault();
    add.mutate(name.trim(), {
      onSuccess: () => {
        setNaming(false);
        setName("");
        toast({ message: "Passkey added." });
      },
    });
  }

  return (
    <section id="passkeys" className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Passkeys</h2>
        <p className="mt-1 text-[12px] text-muted">
          Sign in with your fingerprint, face, screen lock or a security key instead of a password.
          A passkey also works at the two-factor check.
        </p>
      </div>

      {data.passkeys.length > 0 && (
        <ul className="flex flex-col gap-1">
          {data.passkeys.map((passkey) => (
            <li
              key={passkey.id}
              className="flex items-center gap-3 rounded-xl bg-hover/60 px-3 py-2 text-[13px]"
            >
              <Key width={14} height={14} className="shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{passkey.name}</p>
                <p className="text-[11px] text-muted">
                  Added {timeAgo(passkey.createdAt)}
                  {passkey.lastUsedAt !== null && `, last used ${timeAgo(passkey.lastUsedAt)}`}
                </p>
              </div>
              <button
                type="button"
                className="flex size-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-rose-500/10 hover:text-rose-500"
                aria-label={`Remove ${passkey.name}`}
                disabled={remove.isPending}
                onClick={async () => {
                  const ok = await confirmChange({
                    title: `Remove ${passkey.name}?`,
                    body: "You won't be able to sign in with this passkey any more. You can add it again later.",
                    action: "Remove passkey",
                    danger: true,
                  });
                  if (ok) remove.mutate(passkey.id);
                }}
              >
                <Trash width={14} height={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ErrorText error={remove.error} />

      {!me.user.hasPassword ? (
        <p className="text-[12px] text-muted">Set a password above to add a passkey.</p>
      ) : !available ? (
        <p className="text-[12px] text-muted">
          Passkeys aren&apos;t available on this site yet. Its owner needs to set PUBLIC_URL on the
          server.
        </p>
      ) : !supported ? (
        <p className="text-[12px] text-muted">
          This browser can&apos;t use passkeys. Try a recent browser over HTTPS.
        </p>
      ) : naming ? (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label className="flex flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Passkey name</span>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="For example, work laptop"
              maxLength={60}
              autoFocus
            />
          </label>
          <ErrorText error={shownError(add.error)} />
          <div className="flex gap-2">
            <button type="submit" className="btn-primary" disabled={add.isPending}>
              {add.isPending ? "Waiting for your device…" : "Create passkey"}
            </button>
            <button
              type="button"
              className="btn-quiet"
              onClick={() => {
                setNaming(false);
                add.reset();
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="btn-ghost w-fit" onClick={() => setNaming(true)}>
          Add a passkey
        </button>
      )}
    </section>
  );
}
