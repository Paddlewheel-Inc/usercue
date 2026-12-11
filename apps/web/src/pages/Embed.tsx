import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { CustomCss } from "../components/CustomCss";
import { MaintenanceNotice } from "../components/Maintenance";
import { type EmbedSignInProblem, embedSignIn, takeSsoToken } from "../lib/embedSignIn";
import { useMe } from "../lib/queries";
import { SeasonContext, useSeasonState } from "../lib/season";
import { PageTitle } from "../lib/title";
import { EMBED_SESSION_KEY } from "../lib/visitor";
import { Changelog } from "./Changelog";
import { Feedback } from "./Feedback";
import { Roadmap } from "./Roadmap";

const PAGES = { feedback: Feedback, roadmap: Roadmap, changelog: Changelog };

const isPage = (kind: string): kind is keyof typeof PAGES => Object.hasOwn(PAGES, kind);

function openInNewTab(event: MouseEvent) {
  const target = event.target as HTMLElement;
  if (target.closest("button")) return;
  const anchor = target.closest("a");
  if (!anchor?.href) return;
  event.preventDefault();
  event.stopPropagation();
  window.open(anchor.href, "_blank", "noopener,noreferrer");
}

function useReportHeight() {
  useEffect(() => {
    if (window.parent === window) return;
    const report = () =>
      window.parent.postMessage(
        { type: "usercue:height", height: document.body.scrollHeight },
        "*",
      );
    const observer = new ResizeObserver(report);
    observer.observe(document.body);
    report();
    return () => observer.disconnect();
  }, []);
}

function useExternalLinks() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    element?.addEventListener("click", openInNewTab, true);
    return () => element?.removeEventListener("click", openInNewTab, true);
  }, []);
  return root;
}

function useEmbedSignIn() {
  const qc = useQueryClient();
  const [token] = useState(takeSsoToken);
  const [ready, setReady] = useState(!token);
  const [problem, setProblem] = useState<EmbedSignInProblem | null>(null);

  useEffect(() => {
    if (token === null) return;
    let live = true;
    embedSignIn(token).then((result) => {
      if (!live) return;
      setProblem(result);
      setReady(true);
      void qc.invalidateQueries();
    });
    return () => {
      live = false;
    };
  }, [token, qc]);

  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === EMBED_SESSION_KEY) void qc.invalidateQueries();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [qc]);

  return { ready, problem };
}

function SignInProblem({ problem }: { problem: EmbedSignInProblem }) {
  return (
    <div className="card mb-4 flex flex-col gap-2 px-3.5 py-3 text-[13px] sm:flex-row sm:items-center">
      <p className="min-w-0 flex-1 text-muted">{problem.message}</p>
      {problem.linkUrl && (
        <button
          type="button"
          className="btn-primary h-8 shrink-0 px-3"
          onClick={() => window.open(problem.linkUrl ?? "/", "_blank", "noopener")}
        >
          Sign in to link
        </button>
      )}
    </div>
  );
}

export function Embed({ kind }: { kind: string }) {
  const root = useExternalLinks();
  const seasonal = useSeasonState();
  const signIn = useEmbedSignIn();
  const { data: me } = useMe();
  useReportHeight();
  if (!signIn.ready) return null;
  const maintenance = me?.maintenance;
  if (maintenance && !maintenance.bypass) {
    return (
      <div className="uc-embed mx-auto w-full max-w-3xl bg-bg px-4 py-4">
        <CustomCss />
        <MaintenanceNotice message={maintenance.message} />
      </div>
    );
  }
  if (!isPage(kind)) {
    return (
      <>
        <PageTitle parts={["This embed isn’t available"]} />
        <p className="px-4 py-6 text-center text-[13px] text-muted">This embed isn’t available.</p>
      </>
    );
  }
  const Page = PAGES[kind];

  return (
    <SeasonContext.Provider value={seasonal.hats ? seasonal.season : null}>
      <div ref={root} className="uc-embed mx-auto w-full max-w-3xl bg-bg px-4 py-4">
        <CustomCss />
        {signIn.problem && <SignInProblem problem={signIn.problem} />}
        <Page />
      </div>
    </SeasonContext.Provider>
  );
}
