import { useState } from "react";
import { useLocation } from "wouter";
import { setConsent, useConsent } from "../lib/consent";
import { useMe } from "../lib/queries";
import { ChevronDown } from "./icons";

const COOKIES = [
  { name: "Session", detail: "Keeps you signed in. Only set after you sign in." },
  { name: "Visitor ID", detail: "Remembers your votes and your name on this device for a year." },
  { name: "Theme", detail: "Remembers light or dark mode." },
];

export function CookieNotice() {
  const { data: me } = useMe();
  const consent = useConsent();
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const analytics = Boolean(me?.analyticsId);

  const answered = analytics ? consent === "granted" || consent === "denied" : consent !== null;
  if (!me || answered || location.startsWith("/embed") || location.startsWith("/admin")) {
    return null;
  }

  return (
    <section
      aria-label="Cookie notice"
      className="card fixed inset-x-3 bottom-3 z-40 flex animate-rise flex-col gap-3 p-4 shadow-[var(--shadow)] sm:right-auto sm:bottom-5 sm:left-5 sm:w-96"
    >
      <p className="text-[13px] leading-5">
        {analytics
          ? "This workspace has enabled Google Analytics. With your OK, it uses cookies to count visits and pages. A few other cookies keep you signed in and remember your votes."
          : "We use a few cookies to keep you signed in and remember your votes. No ads, no tracking."}
      </p>
      {open && (
        <ul className="flex flex-col gap-2 text-[12px] leading-5">
          {COOKIES.map((cookie) => (
            <li key={cookie.name}>
              <span className="font-medium">{cookie.name}</span>
              <span className="text-muted"> · {cookie.detail}</span>
            </li>
          ))}
          {analytics && (
            <li>
              <span className="font-medium">Google Analytics</span>
              <span className="text-muted">
                {" "}
                · Counts visits and pages using the _ga cookies. Only set if you accept, and sent to
                Google.
              </span>
            </li>
          )}
          <li className="text-muted">
            If a captcha is turned on, its provider may set its own cookies while the check loads.
          </li>
          <li className="text-muted">
            Depending on how this platform is hosted, extra cookies may be collected. If it is
            self-hosted, the owner controls the server, proxy and any added scripts, and may use
            other cookies or logging that are not listed here. Ask the site owner if you want to
            know more.
          </li>
        </ul>
      )}
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-quiet h-8 gap-1 px-2.5"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          Details
          <ChevronDown
            width={12}
            height={12}
            className={`transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>
        <div className="flex-1" />
        {analytics ? (
          <>
            <button
              type="button"
              className="btn-quiet h-8 px-3"
              onClick={() => setConsent("denied")}
            >
              Decline
            </button>
            <button
              type="button"
              className="btn-primary h-8 px-4"
              onClick={() => setConsent("granted")}
            >
              Accept
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary h-8 px-4" onClick={() => setConsent("seen")}>
            Got it
          </button>
        )}
      </div>
    </section>
  );
}
