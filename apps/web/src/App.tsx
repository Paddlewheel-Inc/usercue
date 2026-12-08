import { ERROR_PAGE_DEFAULTS } from "@usercue/shared";
import { Component, lazy, type ReactNode, Suspense, useEffect } from "react";
import { Redirect, Route, Switch, useLocation } from "wouter";
import { Analytics } from "./components/Analytics";
import { CookieNotice } from "./components/CookieNotice";
import { ExternalLinkNotice } from "./components/ExternalLinkNotice";
import { PublicLayout } from "./components/PublicLayout";
import { StepUpDialog } from "./components/StepUpDialog";
import { applyAccent } from "./lib/accent";
import { useLiveUpdates } from "./lib/live";
import { useMe } from "./lib/queries";
import { applySite } from "./lib/site";
import { useOnline } from "./lib/useOnline";
import { Account } from "./pages/Account";
import { AuthPage } from "./pages/Auth";
import { Feedback } from "./pages/Feedback";
import { JoinPage } from "./pages/Join";
import { Messages } from "./pages/Messages";
import { NotFound } from "./pages/NotFound";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordReset";
import { PostPage } from "./pages/Post";
import { Profile } from "./pages/Profile";
import { Recap } from "./pages/Recap";
import { Releases } from "./pages/Releases";
import { Roadmap } from "./pages/Roadmap";
import { Staff } from "./pages/Staff";
import { StatusPage } from "./pages/Status";
import { UnsubscribePage } from "./pages/Unsubscribe";
import { Welcome } from "./pages/Welcome";

const Changelog = lazy(() =>
  import("./pages/Changelog").then((module) => ({ default: module.Changelog })),
);
const Embed = lazy(() => import("./pages/Embed").then((module) => ({ default: module.Embed })));
const Admin = lazy(() => import("./pages/Admin").then((module) => ({ default: module.Admin })));
const Dashboard = lazy(() =>
  import("./pages/Dashboard").then((module) => ({ default: module.Dashboard })),
);
const Settings = lazy(() =>
  import("./pages/Settings").then((module) => ({ default: module.Settings })),
);
const Tasks = lazy(() => import("./pages/Tasks").then((module) => ({ default: module.Tasks })));
const Reports = lazy(() =>
  import("./pages/Reports").then((module) => ({ default: module.Reports })),
);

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

const Public = ({ children, wide }: { children: ReactNode; wide?: boolean }) => (
  <PublicLayout wide={wide}>{children}</PublicLayout>
);

export function App() {
  const { data: me, isLoading, isError, refetch } = useMe();
  const online = useOnline();
  const [path] = useLocation();
  useLiveUpdates();
  useEffect(() => {
    if (me?.accent) applyAccent(me.accent);
  }, [me?.accent]);
  useEffect(() => {
    if (me?.siteName && me.faviconUrl) applySite(me.siteName, me.faviconUrl);
  }, [me?.siteName, me?.faviconUrl]);
  if (isLoading) {
    return <div className="min-h-dvh bg-bg" aria-busy="true" />;
  }
  if (isError || !me) {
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
      <Switch>
        <Route path="/setup">
          <AuthPage mode="setup" />
        </Route>
        <Route>
          <Redirect to="/setup" />
        </Route>
      </Switch>
    );
  }

  if (me.user?.twoFactorRequired && path.startsWith("/admin")) {
    return <Redirect to="/account" />;
  }

  if (me.onboarding && path.startsWith("/admin") && path !== "/admin/welcome") {
    return <Redirect to="/admin/welcome" />;
  }

  return (
    <>
      <PageBoundary
        key={me.user?.id ?? "signed-out"}
        path={path}
        title={me.errorPages.error.title}
        message={me.errorPages.error.message}
      >
        <Suspense
          fallback={<div className="min-h-dvh bg-bg" aria-label="Loading page" aria-busy="true" />}
        >
          <Switch>
            <Route path="/embed/:kind">{(params) => <Embed kind={params.kind} />}</Route>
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
            <Route path="/releases">
              <Public wide>
                <Releases />
              </Public>
            </Route>
            <Route path="/status">
              <Public>
                <StatusPage />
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
      <CookieNotice />
      <ExternalLinkNotice />
    </>
  );
}
