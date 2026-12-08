import { STATUS_PAGE_LIMITS } from "@usercue/shared";
import { UptimeBars } from "../components/UptimeBars";
import { Empty } from "../components/ui";
import { timeAgo } from "../lib/format";
import { useStatusPage } from "../lib/statusPage";

const STATE = {
  up: { label: "Operational", dot: "bg-emerald-500" },
  down: { label: "Down", dot: "bg-rose-500" },
  unknown: { label: "Waiting for a check", dot: "bg-fg/25" },
} as const;

function Summary({ states }: { states: (keyof typeof STATE)[] }) {
  const down = states.filter((state) => state === "down").length;
  const text =
    states.length === 0
      ? "No services yet"
      : down === 0
        ? "All systems operational"
        : down === states.length
          ? "All systems are down"
          : `${down} of ${states.length} services are down`;
  return (
    <div className="card flex items-center gap-3 px-4 py-3.5">
      <span
        className={`size-2.5 shrink-0 rounded-full ${down ? "bg-rose-500" : states.length ? "bg-emerald-500" : "bg-fg/25"}`}
      />
      <p className="text-[13px] font-medium">{text}</p>
    </div>
  );
}

export function StatusPage() {
  const { data, isLoading, isError } = useStatusPage();
  if (isLoading) return null;
  if (isError || !data) return <Empty title="Status page not found" />;

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{data.title}</h2>
        {data.intro && <p className="mt-1 whitespace-pre-line text-muted">{data.intro}</p>}
        {!data.enabled && (
          <p className="mt-2 text-[12px] text-faint">
            Only people who manage settings can see this page until it is turned on.
          </p>
        )}
      </div>
      <Summary states={data.monitors.map((monitor) => monitor.state)} />
      {data.monitors.length > 0 && (
        <ul className="card divide-y divide-line">
          {data.monitors.map((monitor) => {
            const state = STATE[monitor.state];
            return (
              <li key={monitor.id} className="flex flex-col gap-3 px-4 py-4">
                <div className="flex items-center gap-3">
                  <span className={`size-2 shrink-0 rounded-full ${state.dot}`} />
                  <p className="min-w-0 flex-1 truncate text-[13px] font-medium">{monitor.name}</p>
                  <span className="text-[12px] text-muted">{state.label}</span>
                </div>
                <UptimeBars
                  days={monitor.days}
                  label={
                    monitor.uptime === null
                      ? `${monitor.name}: not checked yet`
                      : `${monitor.name}: ${monitor.uptime}% uptime over ${STATUS_PAGE_LIMITS.days} days`
                  }
                />
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-faint">
                  <span className="max-[640px]:hidden">{STATUS_PAGE_LIMITS.days} days ago</span>
                  <span className="min-[640px]:hidden">30 days ago</span>
                  <span>
                    {monitor.uptime === null ? "No checks yet" : `${monitor.uptime}% uptime`}
                    {monitor.checkedAt ? ` · checked ${timeAgo(monitor.checkedAt)}` : ""}
                  </span>
                  <span>Today</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
