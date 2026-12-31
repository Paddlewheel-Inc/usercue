import { ERROR_PAGE_DEFAULTS } from "@usercue/shared";
import { Component, type ReactNode, Suspense, useEffect } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { Analytics } from "./components/Analytics";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { CookieNotice } from "./components/CookieNotice";
import { ExternalLinkNotice } from "./components/ExternalLinkNotice";
import { InstallPrompt } from "./components/InstallPrompt";
import { MaintenancePage } from "./components/Maintenance";
import { PublicLayout } from "./components/PublicLayout";
import { StepUpDialog } from "./components/StepUpDialog";
import { applyAccent } from "./lib/accent";
import { lazyPage } from "./lib/lazyPage";
import { useLiveUpdates } from "./lib/live";
import { type PreloadPage, pagesToPreload } from "./lib/preloadPages";
import { useMe } from "./lib/queries";
import { applyFavicon, saveSiteName } from "./lib/site";
import { PageTitle } from "./lib/title";
import { useHostedAvailability } from "./lib/useHostedAvailability";
import { useOnline } from "./lib/useOnline";
import { Feedback } from "./pages/Feedback";
import { NotFound } from "./pages/NotFound";
import { PostPage } from "./pages/Post";
import { Roadmap } from "./pages/Roadmap";

const Changelog = lazyPage(() => import("./pages/Changelog").then((module) => module.Changelog));
const Embed = lazyPage(() => import("./pages/Embed").then((module) => module.Embed));
const Admin = lazyPage(() => import("./pages/Admin").then((module) => module.Admin));
const Dashboard = lazyPage(() => import("./pages/Dashboard").then((module) => module.Dashboard));
const Settings = lazyPage(() => import("./pages/Settings").then((module) => module.Settings));
const Tasks = lazyPage(() => import("./pages/Tasks").then((module) => module.Tasks));
const Reports = lazyPage(() => import("./pages/Reports").then((module) => module.Reports));
const Welcome = lazyPage(() => import("./pages/Welcome").then((module) => module.Welcome));
const Account = lazyPage(() => import("./pages/Account").then((module) => module.Account));
const AuthPage = lazyPage(() => import("./pages/Auth").then((module) => module.AuthPage));
const JoinPage = lazyPage(() => import("./pages/Join").then((module) => module.JoinPage));
const Messages = lazyPage(() => import("./pages/Messages").then((module) => module.Messages));
const Profile = lazyPage(() => import("./pages/Profile").then((module) => module.Profile));
const Recap = lazyPage(() => import("./pages/Recap").then((module) => module.Recap));
const Staff = lazyPage(() => import("./pages/Staff").then((module) => module.Staff));
const ForgotPasswordPage = lazyPage(() =>
  import("./pages/PasswordReset").then((module) => module.ForgotPasswordPage),
);
const ResetPasswordPage = lazyPage(() =>
  import("./pages/PasswordReset").then((module) => module.ResetPasswordPage),
);
const SubscriptionPage = lazyPage(() =>
  import("./pages/Subscription").then((module) => module.SubscriptionPage),
);
const UnsubscribePage = lazyPage(() =>
  import("./pages/Unsubscribe").then((module) => module.UnsubscribePage),
);
const PRELOADS: Record<PreloadPage, { preload: () => Promise<unknown> }> = {
  auth: AuthPage,
  "forgot-password": ForgotPasswordPage,
  account: Account,
  messages: Messages,
  profile: Profile,
  recap: Recap,
  staff: Staff,
  changelog: Changelog,
  dashboard: Dashboard,
  admin: Admin,
  settings: Settings,
  tasks: Tasks,
  reports: Reports,
  welcome: Welcome,
};

function usePreloadPages(viewer: Parameters<typeof pagesToPreload>[0]) {
  const { signedIn, staff, changelog, onboarding } = viewer;
  useEffect(() => {
    const pages = pagesToPreload({ signedIn, staff, changelog, onboarding });
    const run = () => {
      for (const page of pages) PRELOADS[page].preload().catch(() => {});
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 3000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(run, 1000);
    return () => window.clearTimeout(id);
  }, [signedIn, staff, changelog, onboarding]);
}

const loadingPage = <div className="min-h-dvh bg-bg" aria-label="Loading page" aria-busy="true" />;

type PageBoundaryProps = {
  children: ReactNode;
  path: string;
  title: string;
  message: string;
};

class PageBoundary extends Component<PageBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(previous: { path: string }) {
    if (this.state.failed && previous.path !== this.props.path) this.setState({ failed: false });
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-4 text-center">
          <PageTitle parts={[this.props.title || ERROR_PAGE_DEFAULTS.errorTitle]} />
          <p className="text-[13px] font-medium">
            {navigator.onLine
              ? this.props.title || ERROR_PAGE_DEFAULTS.errorTitle
              : "Reconnect to open this page."}
          </p>
          {navigator.onLine && this.props.message && (
            <p className="max-w-sm whitespace-pre-line text-muted">{this.props.message}</p>
          )}
          <button type="button" className="btn-ghost" onClick={() => window.location.reload()}>
            Try again
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

const SIGN_IN_PATHS = ["/login", "/signin", "/forgot-password", "/reset-password", "/join"];

function openDuringMaintenance(path: string, twoFactorSetup: boolean) {
  if (path.startsWith("/embed/")) return true;
  if (twoFactorSetup && path === "/account") return true;
  return SIGN_IN_PATHS.some((open) => path === open || path.startsWith(`${open}/`));
}

const Public = ({ children, wide }: { children: ReactNode; wide?: boolean }) => (
  <PublicLayout wide={wide}>{children}</PublicLayout>
);

export function App() {
  const { data: me, isLoading, isError, refetch } = useMe();
  const online = useOnline();
  useHostedAvailability(online && isError && !me, Boolean(me));
  const [path] = useLocation();
  useLiveUpdates();
  useEffect(() => {
    if (me?.accent) applyAccent(me.accent);
  }, [me?.accent]);
  useEffect(() => {
    if (me?.faviconUrl) applyFavicon(me.faviconUrl);
  }, [me?.faviconUrl]);
  useEffect(() => {
    if (me?.siteName) saveSiteName(me.siteName);
  }, [me?.siteName]);
  const staff = Boolean(me?.user?.staff);
  usePreloadPages({
    signedIn: Boolean(me?.user),
    staff,
    changelog: Boolean(me?.changelogEnabled) || staff,
    onboarding: Boolean(me?.onboarding),
  });
  if (isLoading) {
    return <div className="min-h-dvh bg-bg" aria-busy="true" />;
  }
  if (!me) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-2 bg-bg px-4 text-center">
        <p className="text-[13px] font-medium">
          {online ? "Couldn’t reach the server" : "You’re offline"}
        </p>
        <p className="text-muted">
          {online
            ? "The site isn’t responding right now. Try again in a moment."
            : "Reconnect to the internet, then try again."}
        </p>
        <button type="button" className="btn-ghost mt-2" onClick={() => refetch()}>
          Try again
        </button>
      </div>
    );
  }

  if (me.needsSetup) {
    return (
      <PageBoundary
        path={path}
        title={me.errorPages.error.title}
        message={me.errorPages.error.message}
      >
        <Suspense fallback={loadingPage}>
          <Switch>
            <Route path="/setup">
              <AuthPage mode="setup" />
            </Route>
            <Route>
              <Redirect to="/setup" />
            </Route>
          </Switch>
        </Suspense>
      </PageBoundary>
    );
  }

  if (me.user?.twoFactorRequired && path.startsWith("/admin")) {
    return <Redirect to="/account" />;
  }

  if (me.onboarding && path.startsWith("/admin") && path !== "/admin/welcome") {
    return <Redirect to="/admin/welcome" />;
  }

  if (
    me.maintenance &&
    !me.maintenance.bypass &&
    !openDuringMaintenance(path, Boolean(me.user?.twoFactorRequired))
  ) {
    return <MaintenancePage message={me.maintenance.message} />;
  }

  return (
    <>
      <PageBoundary
        key={me.user?.id ?? "signed-out"}
        path={path}
        title={me.errorPages.error.title}
        message={me.errorPages.error.message}
      >
        <Suspense fallback={loadingPage}>
          <Switch>
            <Route path="/embed/:kind">{(params) => <Embed kind={params.kind} />}</Route>
            <Route path="/subscription/:token">
              <SubscriptionPage />
            </Route>
            <Route path="/unsubscribe/:token">
              <UnsubscribePage />
            </Route>
            <Route path="/login">
              {me.user?.staff ? (
                <Redirect to="/admin" />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <AuthPage mode="login" />
              )}
            </Route>
            <Route path="/forgot-password">
              {me.user ? <Redirect to="/account" /> : <ForgotPasswordPage />}
            </Route>
            <Route path="/reset-password/:token">
              <ResetPasswordPage />
            </Route>
            <Route path="/signin">
              {me.user ? <Redirect to="/" /> : <AuthPage mode="signin" />}
            </Route>
            <Route path="/setup">
              <Redirect to={me.user?.staff ? "/admin" : "/login"} />
            </Route>
            <Route path="/join/:token">
              {me.user?.staff ? (
                <Redirect to="/admin" />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <JoinPage />
              )}
            </Route>
            <Route path="/account">
              {me.user ? (
                <Public>
                  <Account />
                </Public>
              ) : (
                <Redirect to="/signin" />
              )}
            </Route>
            <Route path="/admin/welcome">
              {me.user?.staff ? <Welcome /> : <Redirect to={me.user ? "/" : "/login"} />}
            </Route>
            <Route path="/admin/settings/:tab?">
              {me.user?.staff ? (
                <Settings />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <Redirect to="/login" />
              )}
            </Route>
            <Route path="/admin/tasks/:id?">
              {me.user?.staff ? (
                <Tasks />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <Redirect to="/login" />
              )}
            </Route>
            <Route path="/admin/reports">
              {me.user?.staff ? (
                <Reports />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <Redirect to="/login" />
              )}
            </Route>
            <Route path="/admin/requests/:id?">
              {me.user?.staff ? (
                <Admin />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <Redirect to="/login" />
              )}
            </Route>
            <Route path="/admin">
              {me.user?.staff ? (
                <Dashboard />
              ) : me.user ? (
                <Redirect to="/" />
              ) : (
                <Redirect to="/login" />
              )}
            </Route>

            <Route path="/changelog/:id">
              <Public wide>
                <Changelog />
              </Public>
            </Route>
            <Route path="/changelog">
              <Public wide>
                <Changelog />
              </Public>
            </Route>
            <Route path="/roadmap">
              <Public wide>
                <Roadmap />
              </Public>
            </Route>
            <Route path="/staff/:id">
              <Public wide>
                <Staff />
              </Public>
            </Route>
            <Route path="/staff">
              <Public wide>
                <Staff />
              </Public>
            </Route>
            <Route path="/recap/:year?">
              <Public>
                <Recap />
              </Public>
            </Route>
            <Route path="/messages">
              <Public>
                <Messages />
              </Public>
            </Route>
            <Route path="/profile/:id">
              <Public>
                <Profile />
              </Public>
            </Route>
            <Route path="/post/:id">
              <Public wide>
                <PostPage />
              </Public>
            </Route>
            <Route path="/board/:board">
              <Public>
                <Feedback />
              </Public>
            </Route>
            <Route path="/">
              <Public>
                <Feedback />
              </Public>
            </Route>
            <Route>
              {me.errorPages.notFound.enabled ? (
                <Public>
                  <NotFound />
                </Public>
              ) : (
                <Redirect to="/" />
              )}
            </Route>
          </Switch>
        </Suspense>
      </PageBoundary>
      <Analytics />
      <StepUpDialog />
      <ConfirmDialog />
      <CookieNotice />
      <InstallPrompt />
      <ExternalLinkNotice />
    </>
  );
}
