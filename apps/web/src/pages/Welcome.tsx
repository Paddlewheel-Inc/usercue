import { SITE_LIMITS } from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Checkbox, ErrorText } from "../components/ui";
import { useCommunitySettings, useSaveCommunitySettings } from "../lib/communityQueries";
import { useFinishOnboarding } from "../lib/onboarding";
import { can, useMe, useSaveBranding, useSaveSettings, useSettings } from "../lib/queries";

const NEXT_STEPS = [
  {
    href: "/admin/settings/team",
    title: "Invite your team",
    body: "Add the people who triage feedback.",
  },
  {
    href: "/admin/settings/auth",
    title: "Choose how people sign in",
    body: "Turn on GitHub, Discord, Google, and more.",
  },
  {
    href: "/admin/settings/notifications",
    title: "Connect email",
    body: "Email followers when their suggestions change status.",
  },
  {
    href: "/admin/settings/branding",
    title: "Brand your board",
    body: "Add a logo, colours, and icons.",
  },
];

export function Welcome() {
  const { data: me } = useMe();
  const { data: settings, error: settingsError } = useSettings();
  const { data: community, error: communityError } = useCommunitySettings();
  const finish = useFinishOnboarding();
  const branding = useSaveBranding();
  const save = useSaveSettings();
  const saveCommunity = useSaveCommunitySettings();
  const [, navigate] = useLocation();
  const canBrand = can(me, "manage_branding");
  const steps = canBrand ? ["name", "access", "done"] : ["access", "done"];
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [guests, setGuests] = useState(true);
  const [guide, setGuide] = useState(true);
  const [changelog, setChangelog] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (loaded || !settings || !community) return;
    setName(settings.siteName ?? "");
    setDescription(settings.siteDescription ?? "");
    setGuests(settings.allowGuestFeedback);
    setChangelog(settings.changelogEnabled);
    setGuide(community.visitorGuide);
    setLoaded(true);
  }, [loaded, settings, community]);

  const done = () => finish.mutate(undefined, { onSuccess: () => navigate("/admin") });
  const skip = (
    <button
      type="button"
      className="text-[12px] text-muted hover:text-fg"
      disabled={finish.isPending}
      onClick={done}
    >
      Skip setup
    </button>
  );

  if (!loaded) {
    const error = settingsError ?? communityError;
    if (!error) return null;
    return (
      <main className="flex min-h-dvh items-center justify-center px-4 py-10">
        <div className="card flex w-full max-w-lg flex-col gap-3 p-6">
          <ErrorText error={error} />
          <ErrorText error={finish.error} />
          <div className="flex justify-end">{skip}</div>
        </div>
      </main>
    );
  }
  const current = steps[step];
  const total = steps.length - 1;
  const next = () => setStep((value) => Math.min(value + 1, steps.length - 1));

  function saveName(event: FormEvent) {
    event.preventDefault();
    branding.mutate(
      { siteName: name.trim(), siteDescription: description.trim() },
      { onSuccess: next },
    );
  }

  function saveAccess(event: FormEvent) {
    event.preventDefault();
    save.mutate(
      { allowGuestFeedback: guests, changelogEnabled: changelog },
      { onSuccess: () => saveCommunity.mutate({ visitorGuide: guide }, { onSuccess: next }) },
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-lg flex-col gap-5">
        <div className="flex items-center justify-between gap-3 px-1">
          <ol className="flex items-center gap-1.5" aria-label="Setup progress">
            {steps.map((id, index) => (
              <li
                key={id}
                aria-current={index === step ? "step" : undefined}
                className={`h-1.5 rounded-full transition-all ${
                  index === step
                    ? "w-6 bg-accent"
                    : index < step
                      ? "w-3 bg-accent/50"
                      : "w-3 bg-line"
                }`}
              />
            ))}
          </ol>
          {current !== "done" && skip}
        </div>
        {current !== "done" && <ErrorText error={finish.error} />}

        <div className="card flex flex-col gap-5 p-6">
          {current === "name" && (
            <form onSubmit={saveName} className="flex flex-col gap-4">
              <div>
                <p className="text-[12px] text-faint">
                  Step {step + 1} of {total}
                </p>
                <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
                  Welcome to UserCue
                </h1>
                <p className="mt-1 text-[13px] text-muted">
                  Name your workspace and describe it in a line. You can change both later in
                  Settings.
                </p>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="px-1 text-[11px] text-muted">Workspace name</span>
                <input
                  className="input"
                  value={name}
                  maxLength={SITE_LIMITS.name}
                  placeholder="Acme Feedback"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="px-1 text-[11px] text-muted">Short description</span>
                <input
                  className="input"
                  value={description}
                  maxLength={SITE_LIMITS.description}
                  placeholder="Tell us what to build next."
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <ErrorText error={branding.error} />
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-quiet" onClick={next}>
                  Skip
                </button>
                <button type="submit" className="btn-primary" disabled={branding.isPending}>
                  Continue
                </button>
              </div>
            </form>
          )}

          {current === "access" && (
            <form onSubmit={saveAccess} className="flex flex-col gap-4">
              <div>
                <p className="text-[12px] text-faint">
                  Step {step + 1} of {total}
                </p>
                <h1 className="mt-1 text-[22px] font-semibold tracking-tight">
                  How people take part
                </h1>
                <p className="mt-1 text-[13px] text-muted">
                  You can change these later in Settings.
                </p>
              </div>
              <div className="flex flex-col gap-3">
                <Checkbox checked={guests} onChange={setGuests}>
                  <span className="flex flex-col">
                    <span>Let guests post and vote</span>
                    <span className="text-[11px] text-muted">
                      People can share feedback without an account. Turn it off to require sign-in.
                    </span>
                  </span>
                </Checkbox>
                <Checkbox checked={guide} onChange={setGuide}>
                  <span className="flex flex-col">
                    <span>Show first-time visitors how it works</span>
                    <span className="text-[11px] text-muted">
                      A short guide on the board explains posting, voting, and following. Visitors
                      can dismiss it.
                    </span>
                  </span>
                </Checkbox>
                <Checkbox checked={changelog} onChange={setChangelog}>
                  <span className="flex flex-col">
                    <span>Publish a changelog</span>
                    <span className="text-[11px] text-muted">
                      Share what shipped and link it to the suggestions it closes.
                    </span>
                  </span>
                </Checkbox>
              </div>
              <ErrorText error={save.error ?? saveCommunity.error} />
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-quiet" onClick={next}>
                  Skip
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={save.isPending || saveCommunity.isPending}
                >
                  Continue
                </button>
              </div>
            </form>
          )}

          {current === "done" && (
            <div className="flex flex-col gap-4">
              <div>
                <h1 className="text-[22px] font-semibold tracking-tight">You’re ready</h1>
                <p className="mt-1 text-[13px] text-muted">
                  Your board is live. You can set up the rest now or later.
                </p>
              </div>
              <ul className="flex flex-col gap-1">
                {NEXT_STEPS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => finish.mutate()}
                      className="flex flex-col rounded-2xl px-3 py-2.5 transition-colors hover:bg-hover"
                    >
                      <span className="text-[13px] font-medium">{item.title}</span>
                      <span className="text-[12px] text-muted">{item.body}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              <ErrorText error={finish.error} />
              <div className="flex justify-end gap-2">
                <Link href="/" className="btn-quiet" onClick={() => finish.mutate()}>
                  View the board
                </Link>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={finish.isPending}
                  onClick={done}
                >
                  Go to the dashboard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
