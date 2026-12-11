import { useLocation, useParams } from "wouter";
import { TaskBrowser } from "../components/TaskBrowser";
import { TaskDetail } from "../components/TaskDetail";
import { useTaskPrefs } from "../lib/taskPrefs";
import { usePageTitle } from "../lib/title";
import { useTask } from "../lib/workQueries";
import { AdminShell } from "./Admin";

export function Tasks() {
  const params = useParams<{ id?: string }>();
  const [, navigate] = useLocation();
  const selected = params.id ? Number(params.id) : undefined;
  const [prefs, setPrefs] = useTaskPrefs();
  const { data: task, isLoading } = useTask(selected);
  usePageTitle(
    selected && isLoading
      ? null
      : [selected !== undefined && (task?.title ?? "Task not found"), "Tasks"],
  );

  return (
    <AdminShell work="tasks">
      {selected ? (
        <>
          <section className="hidden w-96 min-w-0 shrink-0 md:block">
            <TaskBrowser prefs={prefs} onChange={setPrefs} selected={selected} compact />
          </section>
          <section className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-4xl px-5 py-6 sm:px-8 sm:py-8">
              <TaskDetail key={selected} id={selected} onDeleted={() => navigate("/admin/tasks")} />
            </div>
          </section>
        </>
      ) : (
        <section className="min-w-0 flex-1">
          <TaskBrowser prefs={prefs} onChange={setPrefs} />
        </section>
      )}
    </AdminShell>
  );
}
