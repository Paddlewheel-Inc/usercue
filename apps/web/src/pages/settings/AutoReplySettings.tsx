import { BOT_LIMITS, LIMITS, tagColorHex } from "@usercue/shared";
import { type FormEvent, useRef, useState } from "react";
import { Editor } from "../../components/Editor";
import { Plus, Trash } from "../../components/icons";
import { RichText } from "../../components/RichText";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { SettingsText } from "../../components/SettingsText";
import { Avatar, Checkbox, ErrorText } from "../../components/ui";
import { UPLOAD_FAILED, uploadImage } from "../../lib/api";
import {
  type AutoReplyDraft,
  useAutoReplies,
  useCreateAutoReply,
  useDeleteAutoReply,
  useUpdateAutoReply,
} from "../../lib/autoReplyQueries";
import { useMe, useTags } from "../../lib/queries";

type Tag = { id: number; name: string; color: string };
type Author = { id: number; name: string; avatarUrl: string | null };
type Persona = { name: string; avatarUrl: string };

const CUSTOM = "custom";

function ReplyForm({
  initial,
  tags,
  authors,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  initial: AutoReplyDraft;
  tags: Tag[];
  authors: Author[];
  submitLabel: string;
  pending: boolean;
  error: Error | null;
  onSubmit: (draft: AutoReplyDraft) => void;
  onCancel?: () => void;
}) {
  const [tagId, setTagId] = useState(initial.tagId ? String(initial.tagId) : "");
  const [authorId, setAuthorId] = useState(
    initial.persona ? CUSTOM : initial.authorId ? String(initial.authorId) : "",
  );
  const [persona, setPersona] = useState<Persona>(initial.persona ?? { name: "", avatarUrl: "" });
  const custom = authorId === CUSTOM;
  const [body, setBody] = useState(initial.body);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSubmit({
      tagId: Number(tagId),
      ...(custom ? { persona } : { authorId: Number(authorId) }),
      body,
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">
        <Select
          label="Tag"
          value={tagId}
          onChange={setTagId}
          options={[
            { value: "", label: "Pick a tag" },
            ...tags.map((tag) => ({
              value: String(tag.id),
              label: tag.name,
              icon: (
                <span
                  className="size-2 rounded-full"
                  style={{ background: tagColorHex(tag.color) }}
                />
              ),
            })),
          ]}
        />
        <Select
          label="Post as"
          value={authorId}
          onChange={setAuthorId}
          options={[
            { value: "", label: "Post as" },
            { value: CUSTOM, label: "Custom name" },
            ...authors.map((person) => ({
              value: String(person.id),
              label: person.name,
              icon: <Avatar name={person.name} src={person.avatarUrl} size="sm" />,
            })),
          ]}
        />
      </div>
      {custom && <PersonaFields persona={persona} onChange={setPersona} />}
      <div className="rounded-2xl bg-hover/60 px-3 pt-2.5 pb-2 transition-colors focus-within:bg-hover">
        <Editor
          value={body}
          onChange={setBody}
          placeholder="Reply posted when a suggestion gets this tag"
          maxLength={LIMITS.comment}
        />
      </div>
      <div className="flex items-center gap-2">
        <ErrorText error={error} />
        <div className="flex-1" />
        {onCancel && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="btn-primary h-8 px-3"
          disabled={pending || !tagId || !authorId || (custom && !persona.name.trim())}
        >
          {!onCancel && <Plus width={12} height={12} />}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function PersonaFields({
  persona,
  onChange,
}: {
  persona: Persona;
  onChange: (persona: Persona) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function pick(file: File) {
    setUploading(true);
    setError(null);
    try {
      onChange({ ...persona, avatarUrl: await uploadImage(file) });
    } catch (err) {
      setError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Avatar name={persona.name.trim() || "Team"} src={persona.avatarUrl || null} size="md" />
        <input
          className="input min-w-40 flex-1"
          value={persona.name}
          onChange={(e) => onChange({ ...persona, name: e.target.value })}
          maxLength={BOT_LIMITS.name}
          placeholder="e.g. Support team"
          aria-label="Name shown on the reply"
          autoComplete="off"
        />
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/svg+xml"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void pick(file);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className="btn-ghost"
          disabled={uploading}
          onClick={() => input.current?.click()}
        >
          {uploading ? "Uploading…" : persona.avatarUrl ? "Change picture" : "Add picture"}
        </button>
        {persona.avatarUrl && (
          <button
            type="button"
            className="btn-quiet"
            disabled={uploading}
            onClick={() => onChange({ ...persona, avatarUrl: "" })}
          >
            Remove
          </button>
        )}
      </div>
      <p className="px-1 text-[11px] text-faint">
        No account is created. The name can't match a staff member or a bot.
      </p>
      <ErrorText error={error} />
    </div>
  );
}

export function AutoReplySettings() {
  const { data, error } = useAutoReplies();
  const { data: tagList, error: tagsError } = useTags();
  const tags = tagList ?? [];
  const { data: me } = useMe();
  const create = useCreateAutoReply();
  const update = useUpdateAutoReply();
  const remove = useDeleteAutoReply();
  const [editing, setEditing] = useState<number | null>(null);
  const [formKey, setFormKey] = useState(0);
  const authors = data?.authors ?? [];
  const replies = data?.replies ?? [];

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4">
        <SectionHead title="Auto-replies">
          Post a reply as a team member, or under a custom name, when a suggestion gets a tag,
          either when it is created or when the tag is added later. Each reply is posted once per
          suggestion. Imported posts only get a reply when you turn that on for it, and their
          authors are notified like anyone else.
        </SectionHead>
        {!tagList ? (
          <ErrorText error={tagsError} />
        ) : tags.length === 0 ? (
          <p className="text-[12px] text-muted">
            <SettingsText text="Add a tag under Settings, Tags first." />
          </p>
        ) : (
          <ReplyForm
            key={formKey}
            initial={{ tagId: 0, authorId: me?.user?.id ?? 0, body: "" }}
            tags={tags}
            authors={authors}
            submitLabel="Add auto-reply"
            pending={create.isPending}
            error={create.error}
            onSubmit={(draft) =>
              create.mutate(draft, { onSuccess: () => setFormKey((n) => n + 1) })
            }
          />
        )}
      </section>

      <section className="flex flex-col">
        {!data && <ErrorText error={error} />}
        {data && replies.length === 0 && (
          <p className="text-[12px] text-faint">No auto-replies yet.</p>
        )}
        {replies.length > 0 && (
          <ul>
            {replies.map((reply) =>
              editing === reply.id ? (
                <li key={reply.id} className="border-b py-4 last:border-0">
                  <ReplyForm
                    initial={{
                      tagId: reply.tag.id,
                      body: reply.body,
                      ...(reply.author.id === null
                        ? {
                            persona: {
                              name: reply.author.name,
                              avatarUrl: reply.author.avatarUrl ?? "",
                            },
                          }
                        : { authorId: reply.author.id }),
                    }}
                    tags={tags}
                    authors={authors}
                    submitLabel="Save"
                    pending={update.isPending}
                    error={update.error}
                    onSubmit={(draft) =>
                      update.mutate(
                        { id: reply.id, ...draft },
                        { onSuccess: () => setEditing(null) },
                      )
                    }
                    onCancel={() => {
                      update.reset();
                      setEditing(null);
                    }}
                  />
                </li>
              ) : (
                <li key={reply.id} className="flex items-start gap-3 border-b py-3.5 last:border-0">
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                      <span className="inline-flex h-5 items-center gap-1 rounded-full bg-hover px-2 text-[11px] font-medium text-fg">
                        <span
                          className="size-1.5 rounded-full"
                          style={{ background: tagColorHex(reply.tag.color) }}
                        />
                        {reply.tag.name}
                      </span>
                      <span>as</span>
                      <Avatar name={reply.author.name} src={reply.author.avatarUrl} size="sm" />
                      <span className="text-fg">{reply.author.name}</span>
                      <span className="text-faint">·</span>
                      <span>
                        Sent {reply.sent} {reply.sent === 1 ? "time" : "times"}
                      </span>
                    </p>
                    <div className="text-[13px] leading-5">
                      <RichText html={reply.body} />
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <Checkbox
                        checked={reply.enabled}
                        disabled={update.isPending}
                        onChange={(enabled) => update.mutate({ id: reply.id, enabled })}
                      >
                        On
                      </Checkbox>
                      <Checkbox
                        checked={reply.includeImported}
                        disabled={update.isPending}
                        onChange={(includeImported) =>
                          update.mutate({ id: reply.id, includeImported })
                        }
                      >
                        Also reply to imported posts
                      </Checkbox>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-quiet h-7 px-2.5"
                    onClick={() => {
                      update.reset();
                      setEditing(reply.id);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className="inline-flex size-7 items-center justify-center rounded-full text-faint transition-colors hover:bg-hover hover:text-rose-500"
                    aria-label={`Delete the auto-reply for ${reply.tag.name}`}
                    disabled={remove.isPending}
                    onClick={() => {
                      if (confirm(`Delete the auto-reply for “${reply.tag.name}”?`)) {
                        remove.mutate(reply.id);
                      }
                    }}
                  >
                    <Trash width={13} height={13} />
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
        {editing === null && <ErrorText error={update.error} />}
        <ErrorText error={remove.error} />
      </section>
    </div>
  );
}
