import { type FormEvent, useState } from "react";
import { useSubscribeChangelog } from "../lib/queries";
import { ErrorText } from "./ui";

export function SubscribeForm() {
  const [email, setEmail] = useState("");
  const subscribe = useSubscribeChangelog();

  function submit(event: FormEvent) {
    event.preventDefault();
    subscribe.mutate(email);
  }

  if (subscribe.isSuccess) {
    return (
      <p role="status" className="text-[13px] text-muted">
        Check your inbox to confirm. If you already subscribed, there is nothing else to do.
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <input
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          aria-label="Email address"
          placeholder="Your email"
          className="input min-w-0 flex-1 sm:max-w-xs"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="btn-ghost" disabled={subscribe.isPending}>
          Get updates by email
        </button>
      </div>
      <ErrorText error={subscribe.error} />
    </form>
  );
}
