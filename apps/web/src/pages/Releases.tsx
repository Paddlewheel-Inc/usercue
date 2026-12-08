import { Link } from "wouter";
import { Empty } from "../components/ui";
import { StatusIcon } from "../components/WorkflowIcon";
import { releaseWhen, useReleases } from "../lib/releases";

export function Releases() {
  const { data, isLoading, isError } = useReleases();
  if (isLoading) return null;
  if (isError || !data) return <Empty title="Releases not found" />;
  const upcoming = data.releases.filter((release) => !release.releasedAt);
  const released = data.releases.filter((release) => release.releasedAt);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Releases</h2>
        <p className="mt-1 text-muted">What’s coming in each version, and what already shipped.</p>
        {!data.enabled && (
          <p className="mt-2 text-[12px] text-faint">
            Only staff can see this page until it is turned on in Settings, Releases.
          </p>
        )}
      </div>
      {data.releases.length === 0 && <Empty title="No releases yet" />}
      {[
        { title: "Coming up", items: upcoming },
        { title: "Released", items: released },
      ].map(
        (group) =>
          group.items.length > 0 && (
            <section key={group.title} className="flex flex-col gap-3">
              <h3 className="text-[11px] font-medium tracking-[0.12em] text-faint uppercase">
                {group.title}
              </h3>
              <ol className="relative flex flex-col gap-4 border-l border-line pl-5">
                {group.items.map((release) => (
                  <li key={release.id} className="relative">
                    <span
                      aria-hidden
                      className={`absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-bg ${
                        release.releasedAt ? "bg-emerald-500" : "bg-accent"
                      }`}
                    />
                    <div className="card flex flex-col gap-3 px-4 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <p className="text-[14px] font-semibold tracking-tight">{release.name}</p>
                        <span className="text-[12px] text-muted">{releaseWhen(release)}</span>
                      </div>
                      {release.description && (
                        <p className="whitespace-pre-line text-[13px] text-muted">
                          {release.description}
                        </p>
                      )}
                      {release.posts.length > 0 && (
                        <ul className="flex flex-col gap-1.5">
                          {release.posts.map((post) => (
                            <li key={post.id}>
                              <Link
                                href={`/post/${post.id}`}
                                className="flex items-center gap-2 text-[13px] hover:text-accent-text"
                              >
                                <StatusIcon status={post.status} />
                                <span className="min-w-0 truncate">{post.title}</span>
                              </Link>
                            </li>
                          ))}
                          {release.postCount > release.posts.length && (
                            <li className="text-[12px] text-faint">
                              and {release.postCount - release.posts.length} more
                            </li>
                          )}
                        </ul>
                      )}
                      {release.changelog && (
                        <Link
                          href={`/changelog/${release.changelog.id}`}
                          className="w-fit text-[12px] text-accent-text hover:underline"
                        >
                          Read the changelog: {release.changelog.title}
                        </Link>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ),
      )}
    </div>
  );
}
