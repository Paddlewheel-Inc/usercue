import { useState } from "react";
import { type TaskOptions, useCreateTask, useLinkTaskPost, usePostTasks } from "../lib/workQueries";
import { SectionTitle } from "./details";
import { QuickAdd } from "./QuickAdd";
import { useToast } from "./ui";
import { TaskRow } from "./work";

export function PostTasks({ postId, title }: { postId: number; title: string }) {
  const { data: tasks = [] } = usePostTasks(postId);
  const create = useCreateTask();
  const link = useLinkTaskPost();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const pending = create.isPending || link.isPending;

  const fail = (e: Error) => toast({ message: e.message, tone: "error" });

  function add(taskTitle: string, options?: TaskOptions, done?: () => void) {
    create.mutate(
      { title: taskTitle, ...options },
      {
        onSuccess: (task) =>
          link.mutate(
            { id: task.id, postId },
            {
              onSuccess: () => {
                setOpen(true);
                done?.();
              },
              onError: fail,
            },
          ),
        onError: fail,
      },
    );
  }

  return (
    <section className="flex flex-col gap-2">
      <SectionTitle
        title="Tasks"
        count={tasks.length > 0 ? tasks.length : undefined}
        open={open}
        onToggle={() => setOpen(!open)}
      >
        <button
          type="button"
          className="rounded-full px-2.5 py-1 text-[12px] text-faint transition-colors hover:bg-hover hover:text-fg disabled:opacity-50"
          disabled={pending}
          onClick={() => add(title)}
        >
          Create from this request
        </button>
      </SectionTitle>
      {open && (
        <div className="-mx-1.5 flex flex-col">
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} compact />
          ))}
          <QuickAdd
            placeholder="Add a task for this request"
            pending={pending}
            error={create.error ?? link.error}
            onSubmit={add}
          />
        </div>
      )}
    </section>
  );
}
