import {
  bodyLength,
  buildFormTitle,
  hasDescription,
  isEmptyHtml,
  LIMITS,
  type PostRequirements,
  type PostVisibility,
  requirementProblem,
  tagColorHex,
  templateHtml,
  titleLength,
} from "@usercue/shared";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { BoardForm } from "../lib/api";
import { useDraft } from "../lib/drafts";
import { getSavedName, saveName } from "../lib/format";
import {
  can,
  useAuthMethods,
  useBoardForm,
  useCreatePost,
  useMe,
  useRules,
  useTags,
} from "../lib/queries";
import { tagFits } from "../lib/tagBoards";
import { isEmbedded } from "../lib/visitor";
import { type Answers, answersPayload, FieldInput, missingAnswers } from "./BoardFields";
import { Captcha, type CaptchaHandle, useCaptcha } from "./Captcha";
import { Editor } from "./Editor";
import { Plus } from "./icons";
import { OAuthButtons } from "./OAuthButtons";
import { SimilarPosts } from "./SimilarPosts";
import { Checkbox, ErrorText } from "./ui";
import { PostVisibilityPicker } from "./Visibility";

interface PostDraft {
  title: string;
  body: string;
  answers: Answers;
}

function lengthHint(label: string, length: number, min: number, max: number) {
  if (!min && !max) return null;
  const range =
    min && max
      ? `${min} to ${max} characters`
      : min
        ? `at least ${min} characters`
        : `up to ${max} characters`;
  const unmet = (min > 0 && length < min) || (max > 0 && length > max);
  return { text: `${label} needs ${range}, ${length} so far`, unmet };
}

function Hint({ hint, show }: { hint: ReturnType<typeof lengthHint>; show: boolean }) {
  if (!hint) return null;
  return (
    <p
      className={`text-[11.5px] tabular-nums ${show && hint.unmet ? "text-amber-600" : "text-faint"}`}
    >
      {hint.text}
    </p>
  );
}

export function PostForm({ board, defaultOpen = false }: { board: string; defaultOpen?: boolean }) {
  const { data: form, isError } = useBoardForm(board);
  if (!form && !isError) return <div className="card h-12" aria-hidden />;
  return <BoardPostForm key={board} board={board} form={form ?? null} defaultOpen={defaultOpen} />;
}

const NO_REQUIREMENTS: PostRequirements = {
  titleMin: 0,
  titleMax: 0,
  bodyMin: 0,
  bodyMax: 0,
  bodyRequired: false,
};

function BoardPostForm({
  board,
  form,
  defaultOpen,
}: {
  board: string;
  form: BoardForm | null;
  defaultOpen: boolean;
}) {
  const { data: me } = useMe();
  const { data: methods } = useAuthMethods();
  const create = useCreatePost();
  const [, navigate] = useLocation();
  const allowTags = Boolean(me?.customerTags);
  const requireTags = Boolean(me?.customerTagsRequired);
  const { data: allTags = [] } = useTags(allowTags);
  const tags = allTags.filter((tag) => tagFits(tag, form?.boardId));
  const { data: rules = [] } = useRules();
  const [open, setOpen] = useState(defaultOpen);
  const [postedId, setPostedId] = useState<number | null>(null);
  const fields = form?.fields ?? [];
  const formMode = Boolean(form?.form && fields.length);
  const titlePattern = formMode ? (form?.titlePattern.trim() ?? "") : "";
  const requirements = form?.requirements ?? NO_REQUIREMENTS;
  const startBody = useMemo(
    () => (formMode ? "" : templateHtml(form?.template ?? "")),
    [formMode, form?.template],
  );
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(startBody);
  const [answers, setAnswers] = useState<Answers>({});
  const [editorKey, setEditorKey] = useState(0);
  const [name, setName] = useState(getSavedName);
  const [picked, setTagIds] = useState<number[]>([]);
  const tagIds = picked.filter((id) => tags.some((tag) => tag.id === id));
  const [agreedTo, setAgreedTo] = useState("");
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [privacy, setPrivacy] = useState<{ visibility: PostVisibility; roleIds: number[] }>({
    visibility: "public",
    roleIds: [],
  });
  const canHide = can(me, "manage_posts");
  const privacyReady = privacy.visibility !== "roles" || privacy.roleIds.length > 0;
  const captchaRef = useRef<CaptchaHandle>(null);
  const { enabled: captchaEnabled } = useCaptcha("posts");

  const user = me?.user;
  const identity = me?.identity;
  const guest = !user && !identity;
  const allowGuest = me?.allowGuestFeedback !== false;
  const mustSignIn = guest && !allowGuest;
  const canSignInHere = Boolean(methods?.providers.length) && !isEmbedded();
  const suspended = Boolean(user?.suspended);
  const needsTag = requireTags && tags.length > 0 && tagIds.length === 0;
  const applicableRules = user?.staff
    ? []
    : rules.filter(
        (rule) =>
          (rule.tagId === null || (allowTags && tagIds.includes(rule.tagId))) &&
          (rule.boardId === null || rule.boardId === form?.boardId),
      );
  const rulesKey = applicableRules.map((rule) => rule.id).join(",");
  const agreed = applicableRules.length === 0 || agreedTo === rulesKey;
  const exempt = Boolean(user?.staff);
  const finalTitle = titlePattern
    ? buildFormTitle(titlePattern, fields, answers, LIMITS.title) || title
    : title;
  const missing = missingAnswers(fields, answers);
  const unmet = requirementProblem(
    requirements,
    finalTitle,
    formMode ? null : body,
    form?.template ?? "",
  );
  const ready = exempt || (missing.length === 0 && !unmet && Boolean(finalTitle.trim()));
  const titleHint = lengthHint(
    "Title",
    titleLength(finalTitle),
    requirements.titleMin,
    requirements.titleMax,
  );
  const onlyRequired = requirements.bodyRequired && !requirements.bodyMin && !requirements.bodyMax;
  const described = hasDescription(body, form?.template ?? "");
  const bodyHint = formMode
    ? null
    : onlyRequired
      ? { text: "Description is required", unmet: !described }
      : lengthHint(
          "Description",
          bodyLength(body, form?.template ?? ""),
          requirements.bodyRequired && !described
            ? Math.max(requirements.bodyMin, 1)
            : requirements.bodyMin,
          requirements.bodyMax,
        );
  const canPost =
    !mustSignIn &&
    !suspended &&
    !needsTag &&
    agreed &&
    ready &&
    privacyReady &&
    (!captchaEnabled || Boolean(captchaToken));

  const draftValue = useMemo(() => ({ title, body, answers }), [title, body, answers]);
  const draft = useDraft<PostDraft>({
    key: `post:${board}`,
    value: draftValue,
    isEmpty: (value) =>
      !value.title.trim() &&
      (isEmptyHtml(value.body) || value.body === startBody) &&
      Object.keys(answersPayload(fields, value.answers ?? {})).length === 0,
    restore: (value) => {
      setTitle(typeof value.title === "string" ? value.title : "");
      setBody(typeof value.body === "string" && !formMode ? value.body : startBody);
      setAnswers(value.answers && typeof value.answers === "object" ? value.answers : {});
      setEditorKey((n) => n + 1);
      setOpen(true);
    },
  });

  function resetFields() {
    setTitle("");
    setBody(startBody);
    setAnswers({});
    setEditorKey((n) => n + 1);
  }

  function discardDraft() {
    draft.clear();
    resetFields();
  }

  function answer(id: number, value: string | boolean) {
    setAnswers((current) => ({ ...current, [String(id)]: value }));
  }

  function resetCaptcha() {
    captchaRef.current?.reset();
    setCaptchaToken(null);
  }

  function toggleTag(id: number) {
    setTagIds((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (current.length >= 8) return current;
      return [...current, id];
    });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const author = guest ? name.trim() : undefined;
    if (author) saveName(author);

    create.mutate(
      {
        board,
        title: titlePattern ? title || undefined : title,
        body: formMode ? "" : body,
        fields: fields.length ? answersPayload(fields, answers) : undefined,
        name: author,
        tagIds: allowTags ? tagIds : undefined,
        acceptedRuleIds: applicableRules.length
          ? applicableRules.map((rule) => rule.id)
          : undefined,
        captchaToken: captchaEnabled ? (captchaToken ?? undefined) : undefined,
        ...(canHide && privacy.visibility !== "public"
          ? { visibility: privacy.visibility, roleIds: privacy.roleIds }
          : {}),
      },
      {
        onSuccess: (post) => {
          draft.clear();
          resetFields();
          setTagIds([]);
          setAgreedTo("");
          setPrivacy({ visibility: "public", roleIds: [] });
          resetCaptcha();
          setOpen(false);
          if (isEmbedded()) setPostedId(post.id);
          else navigate(`/post/${post.id}`);
        },
        onError: resetCaptcha,
      },
    );
  }

  return (
    <form onSubmit={submit} className="card overflow-hidden">
      <div className="flex items-center">
        {formMode ? (
          open ? (
            <div className="flex h-12 flex-1 items-center px-4 text-[13px] font-medium">
              New post in {form?.boardName}
            </div>
          ) : (
            <button
              type="button"
              className="flex h-12 min-w-0 flex-1 items-center px-4 text-left text-[13px] text-faint"
              onClick={() => setOpen(true)}
            >
              Share an idea or report a problem…
            </button>
          )
        ) : (
          <input
            className="h-12 min-w-0 flex-1 bg-transparent px-4 text-[13px] outline-none placeholder:text-faint"
            placeholder="Share an idea or report a problem…"
            aria-label="Post title"
            value={title}
            maxLength={LIMITS.title}
            onFocus={() => setOpen(true)}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        )}
        {!open && (
          <button
            type="button"
            aria-label="New suggestion"
            className="btn-primary mr-2 w-8 shrink-0 px-0"
            onClick={() => setOpen(true)}
          >
            <Plus />
          </button>
        )}
      </div>
      {!open && postedId !== null && (
        <p role="status" className="flex items-center gap-2 px-4 pb-3 text-[12px] text-muted">
          Posted.
          <a
            href={`/post/${postedId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-accent-text hover:underline"
          >
            View your post
          </a>
        </p>
      )}
      {open && !formMode && <SimilarPosts text={title} />}
      {open && (
        <div className="flex animate-rise flex-col gap-3 px-4 pb-3">
          {draft.restored && (
            <p className="flex items-center gap-2 text-[12px] text-muted">
              Draft restored
              <button
                type="button"
                className="font-medium text-accent-text hover:underline"
                onClick={discardDraft}
              >
                Discard
              </button>
            </p>
          )}
          {formMode ? (
            <div className="flex flex-col gap-4">
              {!titlePattern && (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="post-title" className="text-[12.5px] font-medium">
                    Title<span className="text-rose-500"> *</span>
                  </label>
                  <input
                    id="post-title"
                    className="input"
                    value={title}
                    maxLength={LIMITS.title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />
                  <Hint hint={titleHint} show={title.length > 0} />
                </div>
              )}
              {fields.map((field) => (
                <FieldInput
                  key={field.id}
                  field={field}
                  value={answers[String(field.id)]}
                  onChange={(value) => answer(field.id, value)}
                />
              ))}
              {titlePattern && (
                <div className="flex flex-col gap-0.5 rounded-xl bg-hover/60 px-3 py-2">
                  <p className="text-[11.5px] text-faint">Title</p>
                  <p className="text-[13px] font-medium">
                    {finalTitle || <span className="text-faint">Built from your answers</span>}
                  </p>
                  <Hint hint={titleHint} show={Boolean(finalTitle)} />
                </div>
              )}
            </div>
          ) : (
            <>
              <Hint hint={titleHint} show={title.length > 0} />
              <Editor
                key={editorKey}
                value={body}
                onChange={setBody}
                maxLength={LIMITS.body}
                placeholder={requirements.bodyRequired ? "Add more detail" : undefined}
                mentions
              />
              <Hint hint={bodyHint} show={body !== startBody && !isEmptyHtml(body)} />
              {fields.length > 0 && (
                <div className="flex flex-col gap-3 border-t pt-3">
                  {fields.map((field) => (
                    <FieldInput
                      key={field.id}
                      field={field}
                      value={answers[String(field.id)]}
                      onChange={(value) => answer(field.id, value)}
                    />
                  ))}
                </div>
              )}
            </>
          )}
          {allowTags && tags.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-[12px] text-muted">
                {requireTags ? "Choose a tag" : "Add a tag (optional)"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {tags.map((tag) => {
                  const selected = tagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      aria-pressed={selected}
                      className={`inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2 text-[11px] font-medium transition-colors ${
                        selected
                          ? "bg-accent-soft text-accent-text"
                          : "bg-hover text-muted hover:text-fg"
                      }`}
                      onClick={() => toggleTag(tag.id)}
                    >
                      <span
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ background: tagColorHex(tag.color) }}
                      />
                      <span className="truncate">{tag.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {guest && canSignInHere && (
            <div className="flex flex-col gap-2 border-t pt-3">
              <OAuthButtons next="board" />
              {allowGuest && (
                <p className="text-center text-[11px] text-faint">or post as a guest</p>
              )}
            </div>
          )}
          {mustSignIn && !canSignInHere && (
            <p className="border-t pt-3 text-[12px] text-muted">
              Sign in is required to share feedback.
              {isEmbedded() && " Open the full board to sign in."}
            </p>
          )}
          {applicableRules.length > 0 && (
            <div className="flex flex-col gap-3 border-t pt-3">
              <p className="text-[12px] text-muted">Before you post</p>
              <ol className="flex flex-col gap-2.5">
                {applicableRules.map((rule, index) => {
                  const scope = tags.find((tag) => tag.id === rule.tagId);
                  return (
                    <li key={rule.id} className="flex gap-2.5 text-[12.5px] leading-5">
                      <span className="w-4 shrink-0 text-right text-faint tabular-nums">
                        {index + 1}.
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{rule.title}</span>
                        {scope && <span className="text-faint"> · {scope.name}</span>}
                        {rule.body && (
                          <span className="block whitespace-pre-line text-muted">{rule.body}</span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <Checkbox
                checked={agreed}
                onChange={(checked) => setAgreedTo(checked ? rulesKey : "")}
              >
                I have read and agree to{" "}
                {applicableRules.length === 1 ? "this rule" : "these rules"}
              </Checkbox>
            </div>
          )}
          {canHide && (
            <div className="flex flex-col gap-2 border-t pt-3">
              <p className="text-[12px] text-muted">Who can see this</p>
              <div className="max-w-72">
                <PostVisibilityPicker
                  visibility={privacy.visibility}
                  roleIds={privacy.roleIds}
                  onChange={setPrivacy}
                />
              </div>
            </div>
          )}
          {captchaEnabled && (
            <div className="flex flex-col gap-2 border-t pt-3">
              <p className="text-[12px] text-muted">Quick check before you post</p>
              <Captcha ref={captchaRef} action="posts" onVerify={setCaptchaToken} />
            </div>
          )}
          <ErrorText error={create.error} />
          <div className="flex items-center gap-2 border-t pt-3">
            {guest && allowGuest && (
              <input
                className="input max-w-40"
                placeholder="Your name"
                aria-label="Your name"
                value={name}
                maxLength={LIMITS.name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            )}
            {(user || identity) && (
              <span className="px-1 text-[13px] text-muted">{user?.name ?? identity?.name}</span>
            )}
            {suspended && <p className="text-xs text-rose-500">Your account has been suspended.</p>}
            <div className="flex-1" />
            <button type="button" className="btn-quiet" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={create.isPending || !canPost}>
              Post
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
