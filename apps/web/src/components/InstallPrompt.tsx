import { useLocation } from "wouter";
import { useConsent } from "../lib/consent";
import {
  dismissInstall,
  installSteps,
  isInstalled,
  promptInstall,
  useCanPromptInstall,
  useInstallDismissed,
} from "../lib/install";
import { useMe } from "../lib/queries";

export function InstallPrompt() {
  const { data: me } = useMe();
  const consent = useConsent();
  const dismissed = useInstallDismissed();
  const canPrompt = useCanPromptInstall();
  const [location] = useLocation();

  if (!me?.installPrompt || me.needsSetup || consent === null || dismissed) return null;
  if (location.startsWith("/embed") || location.startsWith("/admin")) return null;
  const steps = installSteps(navigator.userAgent, navigator.maxTouchPoints);
  if (!steps || isInstalled()) return null;

  return (
    <section
      aria-label={`Install ${me.siteName}`}
      className="card fixed inset-x-3 bottom-3 z-40 flex animate-rise flex-col gap-3 p-4 shadow-[var(--shadow)] sm:right-auto sm:bottom-5 sm:left-5 sm:w-96"
    >
      <div>
        <p className="text-[13px] font-medium">Add {me.siteName} to your home screen</p>
        <p className="mt-1 text-[12px] leading-5 text-muted">
          Open it like an app, without the browser around it.{canPrompt ? "" : ` ${steps}`}
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        {canPrompt ? (
          <>
            <button type="button" className="btn-quiet h-8 px-3" onClick={dismissInstall}>
              Not now
            </button>
            <button type="button" className="btn-primary h-8 px-4" onClick={promptInstall}>
              Install
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary h-8 px-4" onClick={dismissInstall}>
            Got it
          </button>
        )}
      </div>
    </section>
  );
}
