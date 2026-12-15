import { useLocation } from "wouter";
import { ApiError } from "../lib/api";
import { confirmChange } from "../lib/confirmChange";
import { useAuth, useMe } from "../lib/queries";
import { useDeleteAccount } from "../lib/securityQueries";
import { ErrorText, useToast } from "./ui";

export function DeleteAccount() {
  const { data: me } = useMe();
  const remove = useDeleteAccount();
  const { logout } = useAuth();
  const [, navigate] = useLocation();
  const toast = useToast();

  if (!me?.user) return null;
  const needsSignIn = remove.error instanceof ApiError && remove.error.code === "reauth_required";

  async function start() {
    const ok = await confirmChange({
      title: "Delete your account?",
      body: "You're signed out everywhere and your account is gone for good. Your posts and comments stay on the board, shown as Deleted user. This can't be undone.",
      action: "Delete account",
      danger: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync();
    } catch {
      return;
    }
    navigate("/");
    toast({ message: "Your account was deleted." });
  }

  async function signOut() {
    try {
      await logout.mutateAsync();
    } catch {
      return;
    }
    navigate("/signin");
  }

  return (
    <section id="delete-account" className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Delete account</h2>
        <p className="mt-1 text-[12px] text-muted">
          Removes your account, sign-in methods and email settings. Your posts and comments stay on
          the board without your name.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn-quiet bg-rose-500/10 text-rose-500 hover:bg-rose-500/15"
          disabled={remove.isPending}
          onClick={() => void start()}
        >
          {remove.isPending ? "Deleting…" : "Delete account"}
        </button>
        {needsSignIn && (
          <button
            type="button"
            className="btn-ghost"
            disabled={logout.isPending}
            onClick={() => void signOut()}
          >
            Sign out
          </button>
        )}
      </div>
      <ErrorText error={remove.error ?? logout.error} />
    </section>
  );
}
