import { ERROR_PAGE_DEFAULTS } from "@usercue/shared";
import { Link } from "wouter";
import { useMe } from "../lib/queries";
import { usePageTitle } from "../lib/title";

export function NotFound() {
  const { data: me } = useMe();
  const page = me?.errorPages.notFound;
  const title = page?.title || ERROR_PAGE_DEFAULTS.notFoundTitle;
  usePageTitle([title]);
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-24 text-center">
      <p className="text-[11px] font-medium tracking-wide text-faint uppercase">404</p>
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <p className="max-w-sm whitespace-pre-line text-muted">
        {page?.message || ERROR_PAGE_DEFAULTS.notFoundMessage}
      </p>
      <Link href="/" className="btn-ghost mt-3">
        Back to the board
      </Link>
    </div>
  );
}
