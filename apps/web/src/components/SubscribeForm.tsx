import { CHANGELOG_SECTIONS, type ChangelogSection } from "@usercue/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import {
  useMe,
  useMySubscription,
  useSubscribeChangelog,
  useUnsubscribeChangelog,
} from "../lib/queries";
import { OAuthButtons } from "./OAuthButtons";
import { Checkbox, ErrorText } from "./ui";

const OPEN_PARAM = "subscribe";

export function SubscribeForm() {
  const [open, setOpen] = useState(() =>
    new URLSearchParams(window.location.search).has(OPEN_PARAM),
  );

  function start() {
    if (window.parent === window) setOpen(true);
    else window.open(`/changelog?${OPEN_PARAM}=1`, "_blank", "noopener");
  }

  return (
    <div>
      <button type="button" className="btn-ghost" onClick={start}>
        Get updates by email
      </button>
      {open && <SubscribeDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function SubscribeDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data: me } = useMe();
  const subscription = useMySubscription(Boolean(me?.user));

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="subscribe-title"
      className="card m-auto w-[min(26rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <div className="flex flex-col gap-3">
        <p id="subscribe-title" className="text-[13px] font-medium">
          Get updates by email
        </p>
        {!me?.user ? (
          <>
            <p className="text-[12px] text-muted">Sign in so we know where to send them.</p>
            <OAuthButtons next="changelog" />
            <Link href="/signin" className="text-center text-[12px] text-faint hover:text-muted">
              Sign in another way
            </Link>
          </>
        ) : subscription.data ? (
          <Choices
            email={subscription.data.email}
            kinds={subscription.data.kinds}
            onClose={onClose}
          />
        ) : subscription.error ? (
          <ErrorText error={subscription.error} />
        ) : (
          <p className="text-[12px] text-muted">Loading…</p>
        )}
        {(!me?.user || !subscription.data) && (
          <div className="flex justify-end">
            <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
              Cancel
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

function Choices({
  email,
  kinds,
  onClose,
}: {
  email: string | null;
  kinds: string[] | null;
  onClose: () => void;
}) {
  const subscribe = useSubscribeChangelog();
  const unsubscribe = useUnsubscribeChangelog();
  const [picked, setPicked] = useState<ChangelogSection[]>(() =>
    CHANGELOG_SECTIONS.filter((kind) => !kinds?.length || kinds.includes(kind)),
  );

  function submit(event: FormEvent) {
    event.preventDefault();
    subscribe.mutate(picked);
  }

  if (!email || subscribe.isSuccess || unsubscribe.isSuccess) {
    return (
      <>
        <p role="status" className="text-[12px] text-muted">
          {!email
            ? "Your account has no email address. Sign in with an account that has one."
            : unsubscribe.isSuccess
              ? "You're unsubscribed."
              : `You're subscribed. Updates will arrive at ${email}.`}
        </p>
        <div className="flex justify-end">
          <button type="button" className="btn-primary h-8 px-4" onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <p className="text-[12px] text-muted">
        Updates go to <span className="text-fg">{email}</span>.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[12px] text-muted">Send me updates about</legend>
        {CHANGELOG_SECTIONS.map((kind) => (
          <Checkbox
            key={kind}
            checked={picked.includes(kind)}
            onChange={(checked) =>
              setPicked((current) =>
                checked ? [...current, kind] : current.filter((item) => item !== kind),
              )
            }
          >
            {kind}
          </Checkbox>
        ))}
      </fieldset>
      <ErrorText error={subscribe.error ?? unsubscribe.error} />
      <div className="flex justify-end gap-2">
        {kinds && (
          <button
            type="button"
            className="btn-quiet mr-auto h-8 px-3"
            disabled={unsubscribe.isPending}
            onClick={() => unsubscribe.mutate()}
          >
            Unsubscribe
          </button>
        )}
        <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary h-8 px-4"
          disabled={!picked.length || subscribe.isPending}
        >
          {kinds ? "Save" : "Subscribe"}
        </button>
      </div>
    </form>
  );
}
