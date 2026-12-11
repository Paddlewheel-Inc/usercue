import { useState } from "react";
import { Check, Copy } from "../../components/icons";
import { SectionHead } from "../../components/SectionHead";
import { Checkbox, CopyField, ErrorText, useToast } from "../../components/ui";
import {
  exampleCode,
  useAppSignIn,
  useNewSigningSecret,
  useRevealSigningSecret,
  useSaveAppSignIn,
} from "../../lib/appSignIn";
import { copyText } from "../../lib/clipboard";
import {
  appSignInChange,
  confirmChange,
  REPLACE_SIGNING_SECRET,
  trustEmailsChange,
} from "../../lib/confirmChange";

function CodeBlock({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <div>
      <div className="mb-1.5 flex items-center px-1">
        <p className="flex-1 text-[11px] text-muted">{label}</p>
        <button
          type="button"
          className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-muted hover:bg-hover hover:text-fg"
          onClick={async () => {
            if (!(await copyText(value))) {
              toast({
                message: "Couldn't copy. Select the code and copy it by hand.",
                tone: "error",
              });
              return;
            }
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="max-h-96 overflow-auto rounded-2xl bg-hover px-3.5 py-3 text-[12px] leading-5">
        <code>{value}</code>
      </pre>
    </div>
  );
}

export function AppSignInSettings() {
  const { data } = useAppSignIn();
  const save = useSaveAppSignIn();
  const create = useNewSigningSecret();
  const reveal = useRevealSigningSecret();
  const [shown, setShown] = useState<string | null>(null);

  if (!data) return null;

  return (
    <section className="flex flex-col gap-4">
      <SectionHead title="Sign in from your app">
        People already signed in to your own app can vote and comment here without making a new
        account. Your server signs a short token, and this site checks it and signs them in.
      </SectionHead>

      <div className="flex flex-col gap-2">
        <p className="px-1 text-[11px] text-muted">Signing secret</p>
        {data.hasSecret ? (
          <p className="text-[12px] text-muted">
            A secret is saved (fingerprint <code>{data.secretHash}</code>). It is encrypted at rest.
          </p>
        ) : (
          <p className="text-[12px] text-muted">Make a secret to get started.</p>
        )}
        {shown && (
          <>
            <CopyField label="Keep this on your server only" value={shown} />
            <p className="text-[12px] text-muted">
              Anyone with this secret can sign in as any of your app&apos;s users. Never put it in
              browser code.
            </p>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {data.hasSecret && !shown && (
            <button
              type="button"
              className="btn-ghost h-8"
              disabled={reveal.isPending}
              onClick={() => reveal.mutate(undefined, { onSuccess: (r) => setShown(r.secret) })}
            >
              Show secret
            </button>
          )}
          {shown && (
            <button type="button" className="btn-ghost h-8" onClick={() => setShown(null)}>
              Hide secret
            </button>
          )}
          <button
            type="button"
            className={data.hasSecret ? "btn-quiet h-8" : "btn-primary h-8 px-4"}
            disabled={create.isPending}
            onClick={async () => {
              if (data.hasSecret && !(await confirmChange(REPLACE_SIGNING_SECRET))) return;
              create.mutate(undefined, { onSuccess: (r) => setShown(r.secret) });
            }}
          >
            {data.hasSecret ? "Replace secret" : "Make a signing secret"}
          </button>
        </div>
        <ErrorText error={create.error ?? reveal.error} />
      </div>

      <Checkbox
        checked={data.enabled}
        disabled={!data.hasSecret || save.isPending}
        onChange={async (enabled) => {
          if (await confirmChange(appSignInChange(enabled))) {
            save.mutate({ enabled, trustEmails: data.trustEmails });
          }
        }}
      >
        Let people sign in from your app
      </Checkbox>

      <div className="flex flex-col gap-1.5">
        <Checkbox
          checked={data.trustEmails}
          disabled={save.isPending}
          onChange={async (trustEmails) => {
            if (await confirmChange(trustEmailsChange(trustEmails))) {
              save.mutate({ enabled: data.enabled, trustEmails });
            }
          }}
        >
          Trust email addresses from your app
        </Checkbox>
        <p className="pl-7 text-[12px] leading-5 text-muted">
          Only turn this on if your app checks that people own their email address. When it is on,
          someone whose email matches an existing account here is linked to it straight away. Team
          accounts, owners and accounts with two-factor are never linked this way. When it is off,
          they are asked to sign in to their existing account once first.
        </p>
      </div>
      <ErrorText error={save.error} />

      <CopyField label="Sign-in link" value={`${data.signInUrl}?token=TOKEN&next=/`} />
      <CopyField
        label="Feedback widget, signed in"
        value={`<script src="${data.origin}/api/embed.js" data-sso-token="TOKEN" defer></script>`}
      />
      <CodeBlock label="Make a token on your server (Node)" value={exampleCode(data.origin)} />
      <p className="text-[12px] leading-5 text-muted">
        Tokens are HS256 JWTs. They need <code>sub</code>, <code>name</code>, <code>iat</code>,{" "}
        <code>exp</code> and a unique <code>jti</code>, can last up to 10 minutes, and work once.{" "}
        <code>email</code>, <code>avatarUrl</code> (https only) and <code>aud</code> are optional.
        Make a fresh token each time you show the page.
      </p>
    </section>
  );
}
