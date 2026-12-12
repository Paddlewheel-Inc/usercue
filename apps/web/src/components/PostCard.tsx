import { isPmProvider, PM_PROVIDER_LABELS } from "@usercue/shared";
import { useCreateCard, usePostCard, useUnlinkCard } from "../lib/projectManagement";
import { can, useMe } from "../lib/queries";
import { PropertyRow } from "./details";
import { ArrowUpRight } from "./icons";
import { ErrorText } from "./ui";

export function CardRow({ postId }: { postId: number }) {
  const { data: me } = useMe();
  const { data } = usePostCard(postId, can(me, "dashboard"));
  const create = useCreateCard(postId);
  const unlink = useUnlinkCard(postId);
  const canChange = can(me, "change_post_status");
  if (!data || (!data.card && !data.connected)) return null;
  const tool =
    data.provider && isPmProvider(data.provider) ? PM_PROVIDER_LABELS[data.provider] : "";

  return (
    <PropertyRow label="Card">
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-3">
        {data.card ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <a
              href={data.card.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-w-0 items-center gap-1 text-[13px] text-accent-text hover:underline"
            >
              <span className="truncate">{data.card.key || "Open card"}</span>
              <ArrowUpRight width={12} height={12} className="shrink-0" />
            </a>
            {canChange && (
              <button
                type="button"
                className="text-[11px] text-faint hover:text-fg"
                disabled={unlink.isPending}
                title="Unlink the card. It stays in your project tool."
                onClick={() => unlink.mutate()}
              >
                Unlink
              </button>
            )}
          </span>
        ) : canChange ? (
          <button
            type="button"
            className="w-fit text-[13px] text-muted hover:text-fg"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending ? "Creating…" : `Create in ${tool}`}
          </button>
        ) : (
          <span className="text-[13px] text-faint">None</span>
        )}
        <ErrorText error={create.error ?? unlink.error} />
      </div>
    </PropertyRow>
  );
}
