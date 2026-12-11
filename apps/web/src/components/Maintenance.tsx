import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Link } from "wouter";
import { useAuth, useMe } from "../lib/queries";
import { usePageTitle } from "../lib/title";
import { CustomCss } from "./CustomCss";
import { Logo } from "./PublicLayout";
import { ThemeToggle } from "./ThemeToggle";
import { useToast } from "./ui";

const RECHECK_MS = 60_000;

function useRecheck() {
  const qc = useQueryClient();
  useEffect(() => {
    const id = window.setInterval(
      () => void qc.invalidateQueries({ queryKey: ["me"] }),
      RECHECK_MS,
    );
    return () => window.clearInterval(id);
  }, [qc]);
}

export function MaintenancePage({ message }: { message: string }) {
  const { data: me } = useMe();
  const { logout } = useAuth();
  const toast = useToast();
  useRecheck();
  usePageTitle(["Down for maintenance"]);
  const user = me?.user;

  return (
    <div className="uc-public flex min-h-dvh flex-col bg-bg">
      <CustomCss />
      <header className="uc-header">
        <div className="mx-auto flex h-14 w-full max-w-[1080px] items-center justify-end gap-2 px-5">
          <ThemeToggle />
        </div>
      </header>
      <main className="uc-main flex flex-1 items-center justify-center px-5 pb-16">
        <div className="flex w-full max-w-md flex-col items-center gap-5 text-center">
          <Logo large wordmark={false} />
          <div className="flex flex-col items-center gap-2">
            <p className="text-[11px] font-medium tracking-[0.12em] text-faint uppercase">
              Maintenance
            </p>
            <h1 className="text-xl font-semibold tracking-tight">
              {me?.siteName ? `${me.siteName} is down for maintenance` : "Down for maintenance"}
            </h1>
            <p className="whitespace-pre-line break-words text-[14px] leading-6 text-muted">
              {message}
            </p>
          </div>
        </div>
      </main>
      <footer className="uc-footer border-t border-line">
        <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center justify-center gap-x-4 gap-y-2 px-5 py-6 text-[12px] text-muted">
          {user ? (
            <>
              <span>Signed in as {user.name}.</span>
              <button
                type="button"
                className="text-fg underline-offset-2 hover:underline"
                disabled={logout.isPending}
                onClick={() =>
                  logout.mutate(undefined, {
                    onError: (cause) => toast({ message: cause.message, tone: "error" }),
                  })
                }
              >
                Sign out
              </button>
            </>
          ) : (
            <Link href="/login" className="text-fg underline-offset-2 hover:underline">
              Staff sign in
            </Link>
          )}
        </div>
      </footer>
    </div>
  );
}

export function MaintenanceNotice({ message }: { message: string }) {
  useRecheck();
  usePageTitle(["Down for maintenance"]);
  return (
    <div className="card flex flex-col items-center gap-1.5 px-4 py-8 text-center">
      <p className="text-[13px] font-medium">Down for maintenance</p>
      <p className="max-w-sm whitespace-pre-line break-words text-[13px] text-muted">{message}</p>
    </div>
  );
}

export function MaintenanceBanner() {
  const { data: me } = useMe();
  if (!me?.maintenance?.bypass) return null;
  return (
    <div
      role="status"
      className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-accent-soft px-4 py-2 text-center text-[12px] text-accent-text"
    >
      <span className="font-medium">Maintenance mode is on.</span>
      <span className="hidden sm:inline">
        Only people with the Maintenance mode permission can use the site.
      </span>
      {me.user?.staff && (
        <Link
          href="/admin/settings/maintenance"
          className="font-medium underline underline-offset-2"
        >
          Turn it off
        </Link>
      )}
    </div>
  );
}
