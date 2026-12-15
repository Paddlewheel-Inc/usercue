import { useEffect, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useAuthMethods, useMe } from "../lib/queries";
import { isEmbedded } from "../lib/visitor";
import { Close } from "./icons";

const PARAM = "joined";

export function NewAccountNote() {
  const [location, navigate] = useLocation();
  const search = useSearch();
  const [provider] = useState(() => new URLSearchParams(search).get(PARAM));
  const [hidden, setHidden] = useState(false);
  const { data: me } = useMe();
  const { data: methods } = useAuthMethods();

  useEffect(() => {
    if (!provider) return;
    const params = new URLSearchParams(window.location.search);
    params.delete(PARAM);
    const rest = params.toString();
    navigate(`${location}${rest ? `?${rest}` : ""}`, { replace: true });
  }, []);

  const label = methods?.providers.find((method) => method.id === provider)?.label;
  if (!label || !me?.user || hidden || isEmbedded()) return null;

  return (
    <section
      aria-labelledby="new-account-title"
      className="card relative flex animate-in flex-col gap-1 px-5 py-4"
    >
      <button
        type="button"
        aria-label="Dismiss"
        className="absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-fg"
        onClick={() => setHidden(true)}
      >
        <Close width={13} height={13} />
      </button>
      <h2 id="new-account-title" className="pr-8 text-[14px] font-semibold tracking-tight">
        Welcome, you're signed in with a new account
      </h2>
      <p className="pr-8 text-[12px] text-muted">
        Already have an account here? Delete this new one from your{" "}
        <Link href="/account" className="text-accent hover:underline">
          Account page
        </Link>
        , sign in with your usual account, then link {label} under Connected accounts on its Account
        page. After that, {label} signs you in to your usual account.
      </p>
    </section>
  );
}
