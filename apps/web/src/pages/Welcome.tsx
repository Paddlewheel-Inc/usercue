import {
  ACCENTS,
  BOARD_VISIBILITY_LABELS,
  CAPTCHA_PROVIDER_LABELS,
  SITE_LIMITS,
} from "@usercue/shared";
import { type FormEvent, type MouseEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Select } from "../components/Select";
import { Checkbox, CopyField, ErrorText } from "../components/ui";
import { applyAccent } from "../lib/accent";
import { UPLOAD_FAILED, uploadImage } from "../lib/api";
import { useCommunitySettings, useSaveCommunitySettings } from "../lib/communityQueries";
import { useFinishOnboarding } from "../lib/onboarding";
import {
  can,
  useBoards,
  useInviteStaff,
  useMe,
  useSaveBranding,
  useSaveSettings,
  useSettings,
} from "../lib/queries";
import { usePageTitle } from "../lib/title";
import { useSaveBoardVisibility } from "../lib/visibilityQueries";
import {
  type Audience,
  accessPatch,
  boardAudience,
  boardsToChange,
  brandingPatch,
  type InviteOutcome,
  inviteNeedsReading,
  inviteOutcome,
  spamProtected,
} from "../lib/welcome";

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
    body: "Add a dark mode logo, a browser icon, and a link preview.",
  },
];

const AUDIENCES: { value: Audience; label: string; hint: string }[] = [
  {
    value: "public",
    label: BOARD_VISIBILITY_LABELS.public,
    hint: "Anyone can read the board, including people without an account.",
  },
  {
    value: "members",
    label: BOARD_VISIBILITY_LABELS.members,
    hint: "Only people who are signed in can see the board and its posts. Good for feedback from your own team.",
  },
];

type Step = "name" | "access" | "team" | "done";

export function Welcome() {
  const { data: me } = useMe();
  const { data: settings, error: settingsError } = useSettings();
  const { data: community, error: communityError } = useCommunitySettings();
  const { data: boards, error: boardsError } = useBoards();
  const finish = useFinishOnboarding();
  const branding = useSaveBranding();
  const save = useSaveSettings();
  const saveCommunity = useSaveCommunitySettings();
  const saveBoard = useSaveBoardVisibility();
  const [, navigate] = useLocation();
  const canBrand = can(me, "manage_branding");
  const canInvite = can(me, "manage_staff");
  const steps: Step[] = [
    ...(canBrand ? (["name"] as const) : []),
    "access",
    ...(canInvite ? (["team"] as const) : []),
    "done",
  ];
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [logo, setLogo] = useState("");
  const [accent, setAccent] = useState("pink");
  const [audience, setAudience] = useState<Audience | null>(null);
  const [guests, setGuests] = useState(true);
  const [spam, setSpam] = useState(false);
  const [guide, setGuide] = useState(true);
  const [changelog, setChangelog] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const savedAccent = useRef<string | undefined>(undefined);
  usePageTitle(["Set up your workspace"]);

  useEffect(() => {
    savedAccent.current = settings?.accent;
  }, [settings?.accent]);

  useEffect(
    () => () => {
      if (savedAccent.current) applyAccent(savedAccent.current);
    },
    [],
  );

  useEffect(() => {
    if (loaded || !settings || !community || !boards) return;
    setName(settings.siteName ?? "");
    setDescription(settings.siteDescription ?? "");
    setLogo(settings.logoUrl ?? "");
    setAccent(settings.accent);
    setAudience(
      can(me, "manage_boards") ? boardAudience(boards.map((board) => board.visibility)) : null,
    );
    setGuests(settings.allowGuestFeedback);
    setSpam(spamProtected(settings.captcha));
    setChangelog(settings.changelogEnabled);
    setGuide(community.visitorGuide);
    setLoaded(true);
  }, [loaded, settings, community, boards, me]);

  const resetAccent = () => {
    if (settings) applyAccent(settings.accent);
  };
  const done = (href = "/admin") => finish.mutate(undefined, { onSuccess: () => navigate(href) });
  const finishTo = (href: string) => (event: MouseEvent) => {
    event.preventDefault();
    if (!finish.isPending) done(href);
  };
  const skip = (
    <button
      type="button"
      className="text-[12px] text-muted hover:text-fg"
      disabled={finish.isPending}
      onClick={() => {
        resetAccent();
        done();
      }}
    >
      Skip setup
    </button>
  );

  if (!loaded || !settings || !boards) {
    const error = settingsError ?? communityError ?? boardsError;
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
  const saved = settings;
  const captcha = settings.captcha;
  const spamBefore = spamProtected(captcha);
  const spamLocked = captcha.fromEnv.posts && captcha.fromEnv.comments && captcha.fromEnv.login;
  const membersOnly = audience === "members";
  const accessPending = save.isPending || saveBoard.isPending || saveCommunity.isPending;
  const nextSteps = canInvite
    ? NEXT_STEPS.filter((item) => item.href !== "/admin/settings/team")
    : NEXT_STEPS;

  function saveName(event: FormEvent) {
    event.preventDefault();
    branding.mutate(brandingPatch(saved, { name, description, logo, accent }), {
      onSuccess: next,
    });
  }

  async function saveAccess(event: FormEvent) {
    event.preventDefault();
    try {
      await save.mutateAsync(
        accessPatch(spamBefore, { audience, guests, spam, changelog }, captcha.fromEnv),
      );
      if (audience) {
        for (const slug of boardsToChange(boards ?? [], audience)) {
          await saveBoard.mutateAsync({ slug, visibility: audience, roleIds: [] });
        }
      }
      await saveCommunity.mutateAsync({ visitorGuide: guide });
      next();
    } catch {}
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
                  Name your workspace, describe it in a line, and make it look like yours. You can
                  change all of this later in Settings.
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
              <LogoField value={logo} busy={uploading} onBusy={setUploading} onChange={setLogo} />
              <PaletteField
                value={accent}
                onChange={(value) => {
                  setAccent(value);
                  applyAccent(value);
                }}
              />
              <ErrorText error={branding.error} />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="btn-quiet"
                  disabled={branding.isPending}
                  onClick={() => {
                    resetAccent();
                    next();
                  }}
                >
                  Skip
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={branding.isPending || uploading}
                >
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
              {audience && (
                <div className="flex flex-col gap-1.5">
                  <div className="w-64">
                    <Select
                      label="Who can see the board"
                      value={audience}
                      options={AUDIENCES}
                      onChange={setAudience}
                    />
                  </div>
                  <p className="px-1 text-[11px] text-muted">
                    {AUDIENCES.find((item) => item.value === audience)?.hint}
                  </p>
                </div>
              )}
              <div className="flex flex-col gap-3">
                <Checkbox
                  checked={guests && !membersOnly}
                  disabled={membersOnly}
                  onChange={setGuests}
                >
                  <span className="flex flex-col">
                    <span>Let guests post and vote</span>
                    <span className="text-[11px] text-muted">
                      {membersOnly
                        ? "Only signed-in people can see the board, so guests can't take part."
                        : "People can share feedback without an account. Turn it off to require sign-in."}
                    </span>
                  </span>
                </Checkbox>
                {captcha.configured && captcha.provider && !spamLocked && (
                  <Checkbox checked={spam} onChange={setSpam}>
                    <span className="flex flex-col">
                      <span>Protect against spam</span>
                      <span className="text-[11px] text-muted">
                        {captcha.provider === "altcha"
                          ? "Before someone posts, comments, or signs in, their browser solves a small puzzle. Nothing is sent to a third party."
                          : `People complete a ${CAPTCHA_PROVIDER_LABELS[captcha.provider]} check before they post, comment, or sign in.`}
                      </span>
                    </span>
                  </Checkbox>
                )}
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
              <ErrorText error={save.error ?? saveBoard.error ?? saveCommunity.error} />
              <div className="flex justify-end gap-2">
                <button type="button" className="btn-quiet" disabled={accessPending} onClick={next}>
                  Skip
                </button>
                <button type="submit" className="btn-primary" disabled={accessPending}>
                  Continue
                </button>
              </div>
            </form>
          )}

          {current === "team" && (
            <TeamStep
              step={step}
              total={total}
              seats={settings.plan.limits.find((limit) => limit.key === "staffSeats")}
              onNext={next}
            />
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
                {nextSteps.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={finishTo(item.href)}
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
                <Link href="/" className="btn-quiet" onClick={finishTo("/")}>
                  View the board
                </Link>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={finish.isPending}
                  onClick={() => done()}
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

function LogoField({
  value,
  busy,
  onBusy,
  onChange,
}: {
  value: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onChange: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<Error | null>(null);

  async function pick(file: File) {
    onBusy(true);
    setError(null);
    try {
      onChange(await uploadImage(file));
    } catch (err) {
      setError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      onBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="px-1 text-[11px] text-muted">Logo</span>
      <div className="flex items-center gap-3">
        <span className="inline-flex h-12 w-28 shrink-0 items-center justify-center rounded-xl bg-hover px-3">
          <img src={value || "/usercue.svg"} alt="" className="max-h-7 max-w-full object-contain" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pick(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={busy}
              onClick={() => input.current?.click()}
            >
              {busy ? "Uploading…" : value ? "Change" : "Upload logo"}
            </button>
            {value && (
              <button
                type="button"
                className="btn-quiet h-7 px-2.5"
                disabled={busy}
                onClick={() => onChange("")}
              >
                Remove
              </button>
            )}
          </div>
          <span className="px-1 text-[11px] text-faint">
            Shown in the header. PNG, JPEG, or SVG.
          </span>
        </div>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

function PaletteField({ value, onChange }: { value: string; onChange: (accent: string) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="px-1 text-[11px] text-muted" id="welcome-palette">
        Colour
      </span>
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby="welcome-palette">
        {ACCENTS.map((color) => {
          const selected = value === color.id;
          return (
            <button
              key={color.id}
              type="button"
              aria-pressed={selected}
              title={color.label}
              onClick={() => onChange(color.id)}
              className="inline-flex size-8 items-center justify-center rounded-full"
            >
              <span
                className="size-6 rounded-full transition-shadow"
                style={{
                  background: color.hex,
                  boxShadow: selected
                    ? `0 0 0 2px var(--surface), 0 0 0 3.5px ${color.hex}`
                    : undefined,
                }}
              />
              <span className="sr-only">{color.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TeamStep({
  step,
  total,
  seats,
  onNext,
}: {
  step: number;
  total: number;
  seats: { reached: boolean; max: number | null } | undefined;
  onNext: () => void;
}) {
  const invite = useInviteStaff();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<InviteOutcome[]>([]);
  const full = Boolean(seats?.reached);

  function send(then?: () => void) {
    const address = email.trim();
    invite.mutate(address, {
      onSuccess: (row) => {
        const outcome = inviteOutcome(address, row);
        setEmail("");
        setSent((list) => [...list, outcome]);
        if (!inviteNeedsReading(outcome)) then?.();
      },
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (email.trim()) send();
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-[12px] text-faint">
          Step {step + 1} of {total}
        </p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight">Invite your team</h1>
        <p className="mt-1 text-[13px] text-muted">
          Add the people who triage feedback. Each gets a link to set their own password. You can
          invite more later in Settings.
        </p>
      </div>
      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row">
        <input
          className="input"
          type="email"
          aria-label="Email address"
          placeholder="teammate@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={full}
        />
        <button
          type="submit"
          className="btn-primary shrink-0"
          disabled={invite.isPending || full || !email.trim()}
        >
          Invite
        </button>
      </form>
      {full && seats?.max != null && (
        <p className="text-[12px] text-muted">
          Your plan's {seats.max} staff seats are in use, so nobody else can be invited for now.
        </p>
      )}
      <ErrorText error={invite.error} />
      {sent.length > 0 && (
        <ul className="flex flex-col gap-3">
          {sent.map((item, index) => (
            <li key={`${index}-${item.email}`}>
              {item.kind === "link" ? (
                <CopyField
                  label={
                    item.emailing
                      ? `Emailing an invite to ${item.email}. You can also copy the link`
                      : `Send ${item.email} this link`
                  }
                  value={item.url}
                />
              ) : (
                <p className="px-1 text-[12px] text-muted">
                  {item.kind === "promoted"
                    ? `${item.name} already had an account. They can now open the workspace.`
                    : `An owner needs to approve inviting ${item.email}.`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-end gap-2">
        {sent.length === 0 && (
          <button type="button" className="btn-quiet" disabled={invite.isPending} onClick={onNext}>
            Skip
          </button>
        )}
        <button
          type="button"
          className="btn-primary"
          disabled={invite.isPending}
          onClick={() => (email.trim() && !full ? send(onNext) : onNext())}
        >
          Continue
        </button>
      </div>
    </div>
  );
}
