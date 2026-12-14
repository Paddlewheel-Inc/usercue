import { useEffect, useRef, useState } from "react";
import { Link, Redirect, useLocation, useParams } from "wouter";
import { RecapCover } from "../components/RecapCover";
import { RecapStory } from "../components/RecapStory";
import { Select } from "../components/Select";
import { Empty } from "../components/ui";
import { isGone } from "../lib/api";
import { useMe } from "../lib/queries";
import { dismissShownRecap, useRecap } from "../lib/recap";
import { usePageTitle } from "../lib/title";
import { useWorkflow } from "../lib/workflow";

const MONTHS = new Intl.DateTimeFormat(undefined, { month: "long", timeZone: "UTC" });
const monthName = (month: number) => MONTHS.format(new Date(Date.UTC(2000, month - 1, 1)));
const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString()} ${n === 1 ? one : many}`;

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div className="card flex flex-col gap-1 px-4 py-4">
      <span className="text-2xl font-semibold tracking-tight tabular-nums">
        {value.toLocaleString()}
      </span>
      <span className="text-[12px] text-muted">{label}</span>
    </div>
  );
}

export function Recap() {
  const params = useParams<{ year?: string }>();
  const [, navigate] = useLocation();
  const { data: me } = useMe();
  const { statuses } = useWorkflow();
  const [watched, setWatched] = useState<number | null>(null);
  const replay = useRef<HTMLButtonElement>(null);
  const asked = params.year && /^\d{4}$/.test(params.year) ? Number(params.year) : undefined;
  const signedIn = Boolean(me?.user);
  const open = me?.recapYear ?? null;
  const past = me?.recapPastYear ?? null;
  const ready = open !== null && Boolean(me?.hasRecap);
  const available = ready || past !== null;
  const userId = me?.user?.id;
  const { data, isLoading, error } = useRecap(
    asked,
    signedIn && Boolean(me?.recapEnabled) && available,
  );
  const shownYear = data?.year;
  useEffect(() => {
    if (userId !== undefined && shownYear !== undefined && ready) {
      dismissShownRecap(userId, shownYear, open);
    }
  }, [userId, shownYear, open, ready]);
  usePageTitle(
    !me?.recapEnabled
      ? ["Recaps are turned off"]
      : !available && open === null
        ? ["Year in review opens on 1 November"]
        : !available
          ? ["No recap for you this year"]
          : isLoading
            ? null
            : [!data || isGone(error) ? "No recap here" : `Year in review ${data.year}`],
  );

  if (!signedIn) return <Redirect to="/signin" />;
  if (!me?.recapEnabled) return <Empty title="Recaps are turned off" />;
  if (!available && open === null) {
    return (
      <Empty title="Year in review opens on 1 November">Come back then to see your year.</Empty>
    );
  }
  if (!available) {
    return (
      <Empty title="No recap for you this year">
        Recaps are for people who shared, voted or commented before 1 November. Take part next year
        to get one.
      </Empty>
    );
  }
  if (isLoading) return null;
  if (!data || isGone(error)) {
    return <Empty title="No recap here">{error?.message}</Empty>;
  }

  const quiet =
    data.posts + data.votesCast + data.comments + data.votesReceived + data.shipped === 0;
  const thisYear = data.year === open;
  const statusName = (id: string) => statuses.find((status) => status.id === id)?.name ?? id;
  const closeStory = () => {
    setWatched(data.year);
    requestAnimationFrame(() => replay.current?.focus());
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.12em] text-faint uppercase">
            Year in review
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">
            Your {data.year} on {me.siteName}
          </h2>
        </div>
        {data.years.length > 1 && (
          <div className="w-32">
            <Select
              label="Year"
              value={String(data.year)}
              options={data.years.map((year) => ({ value: String(year), label: String(year) }))}
              onChange={(year) => navigate(`/recap/${year}`)}
            />
          </div>
        )}
      </div>

      {!quiet && <RecapCover ref={replay} year={data.year} onPlay={() => setWatched(null)} />}

      {!quiet && watched !== data.year && (
        <RecapStory
          data={data}
          siteName={me.siteName}
          statusName={statusName}
          onClose={closeStory}
        />
      )}

      {quiet ? (
        <Empty title={`Nothing to look back on for ${data.year}`}>
          {thisYear ? "Your activity this year will show up here." : undefined}
        </Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 min-[640px]:grid-cols-3">
            <Stat
              value={data.posts}
              label={data.posts === 1 ? "Suggestion shared" : "Suggestions shared"}
            />
            <Stat value={data.votesReceived} label="Votes on your suggestions" />
            <Stat
              value={data.shipped}
              label={data.shipped === 1 ? "Your idea shipped" : "Your ideas shipped"}
            />
            <Stat value={data.votesCast} label="Votes you cast" />
            <Stat value={data.comments} label={data.comments === 1 ? "Comment" : "Comments"} />
            {data.busiestMonth !== null && (
              <div className="card flex flex-col gap-1 px-4 py-4">
                <span className="text-2xl font-semibold tracking-tight">
                  {monthName(data.busiestMonth)}
                </span>
                <span className="text-[12px] text-muted">Your busiest month</span>
              </div>
            )}
          </div>

          {data.topPost && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[13px] font-medium">Your most popular suggestion</h3>
              <Link
                href={`/post/${data.topPost.id}`}
                className="card lift flex items-center gap-3 px-4 py-3.5"
              >
                <span className="min-w-0 flex-1 truncate text-[13px]">{data.topPost.title}</span>
                <span className="shrink-0 text-[12px] text-muted">
                  {count(data.topPost.votes, "vote", "votes")} · {statusName(data.topPost.status)}
                </span>
              </Link>
            </section>
          )}

          {data.shippedPosts.length > 0 && (
            <section className="flex flex-col gap-2">
              <h3 className="text-[13px] font-medium">Shipped from your ideas</h3>
              <ul className="card divide-y divide-line">
                {data.shippedPosts.map((post) => (
                  <li key={post.id}>
                    <Link
                      href={`/post/${post.id}`}
                      className="block truncate px-4 py-3 text-[13px] hover:text-accent-text"
                    >
                      {post.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {data.topBoard && (
            <p className="text-[13px] text-muted">
              You posted most on <span className="text-fg">{data.topBoard.name}</span>, with{" "}
              {count(data.topBoard.posts, "suggestion", "suggestions")}.
            </p>
          )}
        </>
      )}

      <div className="card flex flex-col gap-1 bg-accent-soft/40 px-4 py-4">
        <p className="text-[13px] font-medium">Across the community</p>
        <p className="text-[13px] text-muted">
          In {data.year}, {count(data.community.people, "person", "people")} took part. They shared{" "}
          {count(data.community.posts, "suggestion", "suggestions")}, and{" "}
          {data.community.shipped.toLocaleString()} shipped.
        </p>
      </div>
    </div>
  );
}
