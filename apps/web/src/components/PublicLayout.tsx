import { SITE_DEFAULTS } from "@usercue/shared";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { resetConsent } from "../lib/consent";
import { useSiteLinks } from "../lib/customize";
import { useAuth, useMe } from "../lib/queries";
import { SeasonContext, setSeasonalHidden, useSeasonState } from "../lib/season";
import { type Theme, useTheme } from "../lib/theme";
import { CustomCss } from "./CustomCss";
import { IconPreview } from "./CustomIcons";
import { ArrowUpRight, Close, Menu } from "./icons";
import { MaintenanceBanner } from "./Maintenance";
import { NotificationBell } from "./NotificationBell";
import { SeasonalSky } from "./SeasonalSky";
import { ThemeToggle } from "./ThemeToggle";
import { Avatar, useToast } from "./ui";

const LOGO = "/usercue.svg";
const REPO = "https://github.com/Paddlewheel-Inc/usercue";
const PADDLEWHEEL = "https://paddlewheel.org";
const DOCS = "https://docs.usercue.app";
const DISCORD = "https://discord.usercue.app";
const CHROME = "max-w-[1080px]";

function NavLink({
  href,
  children,
  className = "",
}: {
  href: string;
  children: ReactNode;
  className?: string;
}) {
  const [location] = useLocation();
  const current =
    href === "/"
      ? !location.startsWith("/roadmap") &&
        !location.startsWith("/changelog") &&
        !location.startsWith("/staff")
      : location === href || location.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      className={`inline-flex h-7 items-center rounded-full px-3 text-[13px] transition-colors ${className} ${
        current
          ? "bg-surface font-medium text-fg shadow-[var(--shadow)]"
          : "text-muted hover:bg-hover/70 hover:text-fg"
      }`}
    >
      {children}
    </Link>
  );
}

function CustomNavLinks({ className = "" }: { className?: string }) {
  const { data: links = [] } = useSiteLinks();
  return (
    <>
      {links
        .filter((link) => link.placement === "public")
        .map((link) => (
          <a
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[13px] text-muted transition-colors hover:bg-hover/70 hover:text-fg ${className}`}
          >
            <IconPreview icon={link.icon} size={13} />
            {link.label}
          </a>
        ))}
    </>
  );
}

export function Logo({
  compact = false,
  wordmark = true,
  brand = false,
  large = false,
  theme,
}: {
  compact?: boolean;
  wordmark?: boolean;
  brand?: boolean;
  large?: boolean;
  theme?: Theme;
}) {
  const { data: me } = useMe();
  const [siteTheme] = useTheme();
  const custom =
    (theme ?? siteTheme) === "dark"
      ? me?.logoDarkUrl || me?.logoUrl
      : me?.logoUrl || me?.logoDarkUrl;
  const unbranded = Boolean(me?.hideBranding) && !brand;
  const name = unbranded ? me?.siteName || "" : "UserCue";
  if (unbranded && !custom) {
    const icon =
      me?.faviconUrl && me.faviconUrl !== SITE_DEFAULTS.faviconUrl ? me.faviconUrl : null;
    return (
      <span
        className={`inline-flex items-center gap-2 font-semibold tracking-tight ${large ? "text-xl" : "text-[13px]"}`}
      >
        {icon && (
          <img
            src={icon}
            alt=""
            className={large ? "size-10 object-contain" : "size-5 object-contain"}
          />
        )}
        {name}
      </span>
    );
  }
  const src = brand ? LOGO : custom || LOGO;
  return (
    <span className="inline-flex items-center gap-2 text-[13px] font-semibold tracking-tight">
      <img
        src={src}
        alt={wordmark ? "" : name}
        className={
          large
            ? "h-12 w-auto max-w-48 object-contain"
            : compact
              ? "h-5 w-auto max-w-28 object-contain"
              : "h-6 w-auto max-w-32 object-contain"
        }
      />
      {wordmark ? name : null}
    </span>
  );
}

function FooterLink({
  href,
  external,
  children,
}: {
  href: string;
  external?: boolean;
  children: ReactNode;
}) {
  const className =
    "inline-flex items-center gap-1 text-[13px] text-muted transition-colors hover:text-fg";
  if (external) {
    return (
      <a href={href} target="_blank" rel="noreferrer" className={className}>
        {children}
        <ArrowUpRight className="size-3 opacity-60" />
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

function FooterCol({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[11px] font-medium tracking-[0.12em] text-faint uppercase">{title}</p>
      <ul className="mt-3 flex flex-col gap-2">{children}</ul>
    </div>
  );
}

function SeasonalToggle() {
  const { data: me } = useMe();
  const { season, hidden } = useSeasonState();
  if (!season || !(me?.season.hats || me?.season.effects)) return null;
  return (
    <button
      type="button"
      className="w-fit text-[12px] text-faint transition-colors hover:text-fg"
      onClick={() => setSeasonalHidden(!hidden)}
    >
      {hidden ? "Show seasonal decorations" : "Hide seasonal decorations"}
    </button>
  );
}

function UnbrandedFooter() {
  const { data: me } = useMe();

  return (
    <footer className="uc-footer mt-auto border-t border-line">
      <div className={`mx-auto flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-10 ${CHROME}`}>
        <Link href="/" className="w-fit">
          <Logo wordmark={false} />
        </Link>
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <li>
            <FooterLink href="/">Feedback</FooterLink>
          </li>
          {me?.roadmapEnabled && (
            <li>
              <FooterLink href="/roadmap">Roadmap</FooterLink>
            </li>
          )}
          {me?.changelogEnabled && (
            <li>
              <FooterLink href="/changelog">Changelog</FooterLink>
            </li>
          )}
          {me?.staffPageEnabled && (
            <li>
              <FooterLink href="/staff">Staff</FooterLink>
            </li>
          )}
        </ul>
        <div className="flex-1" />
        <p className="text-[12px] leading-5 text-faint">
          {new Date().getFullYear()} {me?.siteName}
        </p>
        <button
          type="button"
          className="w-fit text-[12px] text-faint transition-colors hover:text-fg"
          onClick={resetConsent}
        >
          Cookie settings
        </button>
        <SeasonalToggle />
      </div>
    </footer>
  );
}

function Footer() {
  const { data: me } = useMe();

  if (me?.hideBranding) return <UnbrandedFooter />;

  return (
    <footer className="uc-footer mt-auto border-t border-line">
      <div
        className={`mx-auto grid grid-cols-2 gap-x-8 gap-y-10 px-5 py-14 min-[720px]:grid-cols-4 ${CHROME}`}
      >
        <div className="col-span-2 flex max-w-xs flex-col gap-3 min-[720px]:col-span-1">
          <Link href="/" className="w-fit">
            <Logo brand wordmark={false} />
          </Link>
          <p className="text-[13px] leading-5 text-muted">
            {me?.roadmapEnabled === false
              ? "Suggestions, votes, and updates."
              : "Suggestions, votes, and a public roadmap."}
          </p>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-muted">
            a
            <a
              href={PADDLEWHEEL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex transition-opacity hover:opacity-70"
            >
              <img src="/paddlewheel.svg" alt="Paddlewheel" className="paddlewheel-mark" />
            </a>
            product
          </p>
          <p className="text-[12px] leading-5 text-faint">
            {new Date().getFullYear()} UserCue by{" "}
            <a
              href={PADDLEWHEEL}
              target="_blank"
              rel="noreferrer"
              className="transition-colors hover:text-fg"
            >
              Paddlewheel Inc.
            </a>
          </p>
          <button
            type="button"
            className="w-fit text-[12px] text-faint transition-colors hover:text-fg"
            onClick={resetConsent}
          >
            Cookie settings
          </button>
          <SeasonalToggle />
        </div>
        <FooterCol title="Product">
          <li>
            <FooterLink href="/">Feedback</FooterLink>
          </li>
          {me?.roadmapEnabled && (
            <li>
              <FooterLink href="/roadmap">Roadmap</FooterLink>
            </li>
          )}
          {me?.changelogEnabled && (
            <li>
              <FooterLink href="/changelog">Changelog</FooterLink>
            </li>
          )}
          {me?.staffPageEnabled && (
            <li>
              <FooterLink href="/staff">Staff</FooterLink>
            </li>
          )}
        </FooterCol>
        <FooterCol title="Developers">
          <li>
            <FooterLink href={REPO} external>
              GitHub
            </FooterLink>
          </li>
          <li>
            <FooterLink href={DOCS} external>
              Documentation
            </FooterLink>
          </li>
          <li>
            <FooterLink href={DISCORD} external>
              Discord
            </FooterLink>
          </li>
        </FooterCol>
        <FooterCol title="Guides">
          <li>
            <FooterLink href={`${DOCS}/quickstart`} external>
              Quickstart
            </FooterLink>
          </li>
          <li>
            <FooterLink href={`${DOCS}/settings`} external>
              Settings
            </FooterLink>
          </li>
          <li>
            <FooterLink href={`${DOCS}/oauth`} external>
              OAuth
            </FooterLink>
          </li>
        </FooterCol>
      </div>
    </footer>
  );
}

function AccountMenu() {
  const { data: me } = useMe();
  const { logout } = useAuth();
  const toast = useToast();
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const user = me?.user;
  const recapYear = me?.hasRecap ? me.recapYear : null;

  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        aria-haspopup="menu"
        className={`inline-flex size-8 items-center justify-center rounded-full transition-[box-shadow,transform] duration-200 ${
          open
            ? "scale-[1.04] shadow-[0_0_0_2px_var(--bg),0_0_0_4px_var(--accent)]"
            : "hover:shadow-[0_0_0_2px_var(--bg),0_0_0_4px_var(--line)]"
        }`}
        onClick={() => setOpen((value) => !value)}
      >
        <Avatar name={user.name} src={user.avatarUrl} size="sm" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute top-full right-0 z-30 mt-3.5 w-52 origin-top-right animate-rise overflow-hidden rounded-xl bg-raised shadow-[var(--shadow-pop)]"
        >
          <div className="px-3 pt-3 pb-2.5 text-center">
            <p className="truncate text-[12px] font-medium tracking-tight text-fg">{user.name}</p>
            <p className="truncate text-[10px] text-faint">{user.email}</p>
          </div>
          <div className="flex flex-col gap-1 px-2.5 pb-2.5">
            {user.staff && (
              <Link
                href="/admin"
                role="menuitem"
                className="inline-flex h-7 w-full items-center justify-center rounded-full bg-hover text-[12px] font-medium text-fg transition-colors hover:bg-line"
                onClick={() => setOpen(false)}
              >
                Workspace
              </Link>
            )}
            <Link
              href="/account"
              role="menuitem"
              className="inline-flex h-7 w-full items-center justify-center rounded-full bg-hover text-[12px] font-medium text-fg transition-colors hover:bg-line"
              onClick={() => setOpen(false)}
            >
              Account
            </Link>
            <Link
              href="/messages"
              role="menuitem"
              className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-full bg-hover text-[12px] font-medium text-fg transition-colors hover:bg-line"
              onClick={() => setOpen(false)}
            >
              Messages
              {(me?.unreadMessages ?? 0) > 0 && (
                <span className="rounded-full bg-accent px-1.5 text-[10px] leading-4 text-white tabular-nums">
                  {me?.unreadMessages}
                </span>
              )}
            </Link>
            {me?.recapEnabled && recapYear !== null && (
              <Link
                href={`/recap/${recapYear}`}
                role="menuitem"
                className="inline-flex h-7 w-full items-center justify-center rounded-full bg-accent-soft text-[12px] font-medium text-accent-text transition-colors hover:bg-accent-soft/70"
                onClick={() => setOpen(false)}
              >
                Your {recapYear} recap
              </Link>
            )}
            <button
              type="button"
              role="menuitem"
              className="inline-flex h-7 items-center justify-center rounded-full text-[11px] text-faint transition-colors hover:bg-hover hover:text-muted"
              onClick={() => {
                setOpen(false);
                logout.mutate(undefined, {
                  onSuccess: () => navigate("/"),
                  onError: (cause) => toast({ message: cause.message, tone: "error" }),
                });
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PublicLayout({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  const { data: me } = useMe();
  const oauthError = new URLSearchParams(useSearch()).get("error");
  const widthClass = wide ? CHROME : "max-w-[720px]";
  const [location] = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location]);

  const showChangelog = Boolean(me?.changelogEnabled || me?.user?.staff);
  const showRoadmap = Boolean(me?.roadmapEnabled || me?.user?.staff);
  const seasonal = useSeasonState();

  return (
    <SeasonContext.Provider value={seasonal.hats ? seasonal.season : null}>
      <div className="uc-public flex min-h-dvh flex-col bg-bg">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2 focus:text-fg focus:shadow-[var(--shadow-pop)]"
        >
          Skip to content
        </a>
        <CustomCss />
        <MaintenanceBanner />
        {seasonal.effects && seasonal.season && <SeasonalSky season={seasonal.season} />}
        <header className="uc-header sticky top-0 z-20 bg-bg/75 backdrop-blur-md">
          <div className={`mx-auto flex h-14 w-full items-center gap-3 px-5 sm:gap-6 ${CHROME}`}>
            <Link href="/">
              <Logo compact wordmark={false} />
            </Link>
            <nav className="hidden items-center gap-1 sm:flex">
              <NavLink href="/">Feedback</NavLink>
              {showRoadmap && <NavLink href="/roadmap">Roadmap</NavLink>}
              {showChangelog && <NavLink href="/changelog">Changelog</NavLink>}
              {me?.staffPageEnabled && <NavLink href="/staff">Staff</NavLink>}
              <CustomNavLinks />
            </nav>
            <div className="flex-1" />
            <ThemeToggle />
            {me?.user ? (
              <>
                <NotificationBell />
                <AccountMenu />
              </>
            ) : (
              <Link
                href="/signin"
                className="hidden h-7 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[13px] text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg sm:inline-flex"
              >
                Sign in
              </Link>
            )}
            <button
              type="button"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg/75 transition-colors hover:bg-fg/[0.06] hover:text-fg sm:hidden"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
            >
              {menuOpen ? <Close /> : <Menu />}
            </button>
          </div>
          {menuOpen && (
            <nav className={`mx-auto flex w-full flex-col gap-1 px-5 pb-4 sm:hidden ${CHROME}`}>
              <NavLink href="/" className="h-9 text-[14px]">
                Feedback
              </NavLink>
              {showRoadmap && (
                <NavLink href="/roadmap" className="h-9 text-[14px]">
                  Roadmap
                </NavLink>
              )}
              {showChangelog && (
                <NavLink href="/changelog" className="h-9 text-[14px]">
                  Changelog
                </NavLink>
              )}
              {me?.staffPageEnabled && (
                <NavLink href="/staff" className="h-9 text-[14px]">
                  Staff
                </NavLink>
              )}
              <CustomNavLinks className="h-9 text-[14px]" />
              {!me?.user && (
                <NavLink href="/signin" className="h-9 text-[14px]">
                  Sign in
                </NavLink>
              )}
            </nav>
          )}
        </header>
        {oauthError && (
          <p className={`mx-auto w-full px-5 pt-4 text-center text-xs text-rose-500 ${CHROME}`}>
            {oauthError}
          </p>
        )}
        <main
          id="main-content"
          tabIndex={-1}
          className={`uc-main mx-auto w-full min-w-0 flex-1 px-5 pt-8 pb-16 outline-none ${widthClass}`}
        >
          {children}
        </main>
        <Footer />
      </div>
    </SeasonContext.Provider>
  );
}
