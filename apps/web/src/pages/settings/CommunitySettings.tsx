import {
  AUTO_ARCHIVE_MAX_DAYS,
  COOLDOWN_CHOICES,
  formatWait,
  GUIDELINES_LIMIT,
} from "@usercue/shared";
import { type FormEvent, useEffect, useState } from "react";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText } from "../../components/ui";
import {
  useCommunitySettings,
  useSaveCommunitySettings,
  useSaveGuidelines,
} from "../../lib/communityQueries";
import { autoArchiveChange, confirmChange } from "../../lib/confirmChange";
import { can, useBoards, useMe } from "../../lib/queries";

const DEFAULT_ARCHIVE_DAYS = 30;

function cooldownOptions(current: number) {
  const choices: number[] = [...COOLDOWN_CHOICES];
  if (!choices.includes(current)) choices.push(current);
  return choices
    .sort((a, b) => a - b)
    .map((seconds) => ({ value: String(seconds), label: seconds ? formatWait(seconds) : "Off" }));
}

export function CommunitySettings() {
  const { data: me } = useMe();
  return (
    <div className="flex flex-col gap-10">
      {can(me, "manage_boards") && <GuidelinesSection />}
      {can(me, "manage_settings") && <ModerationSection />}
    </div>
  );
}

function GuidelinesSection() {
  const { data: boards = [] } = useBoards();
  const save = useSaveGuidelines();
  const [slug, setSlug] = useState("");
  const [text, setText] = useState("");
  const [saved, setSaved] = useState(false);
  const board = boards.find((item) => item.slug === slug) ?? boards[0];

  useEffect(() => {
    if (board) {
      setSlug(board.slug);
      setText(board.guidelines);
    }
  }, [board?.slug, board?.guidelines]);

  if (!board) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!board) return;
    save.mutate(
      { slug: board.slug, guidelines: text },
      {
        onSuccess: () => {
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        },
      },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <div>
        <h2 className="text-[13px] font-medium">Posting guidelines</h2>
        <p className="mt-1 text-[12px] text-muted">
          Shown above the new suggestion form on the board. Markdown works, like **bold**, lists and
          [links](https://example.com). Leave it empty to hide it.
        </p>
      </div>
      {boards.length > 1 && (
        <div className="w-56">
          <Select
            label="Board"
            value={board.slug}
            options={boards.map((item) => ({ value: item.slug, label: item.name }))}
            onChange={setSlug}
          />
        </div>
      )}
      <textarea
        className="input h-auto min-h-32 resize-y rounded-2xl py-2.5 font-mono text-[12px] leading-5"
        aria-label={`Posting guidelines for ${board.name}`}
        placeholder="For example: search before you post, and keep one idea per suggestion."
        value={text}
        maxLength={GUIDELINES_LIMIT}
        rows={6}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="btn-primary"
          disabled={save.isPending || text === board.guidelines}
        >
          Save guidelines
        </button>
        {saved && <span className="text-[12px] text-muted">Saved</span>}
        <ErrorText error={save.error} />
      </div>
    </form>
  );
}

function ModerationSection() {
  const { data } = useCommunitySettings();
  const save = useSaveCommunitySettings();
  const [days, setDays] = useState("");

  useEffect(() => {
    if (data) setDays(String(data.autoArchiveDays || DEFAULT_ARCHIVE_DAYS));
  }, [data?.autoArchiveDays]);

  if (!data) return null;
  const archiving = data.autoArchiveDays > 0;
  const parsed = Number(days);
  const validDays = Number.isInteger(parsed) && parsed >= 1 && parsed <= AUTO_ARCHIVE_MAX_DAYS;
  const errorFor = (...fields: (keyof NonNullable<typeof save.variables>)[]) =>
    fields.some((field) => save.variables?.[field] !== undefined) ? save.error : null;

  return (
    <>
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Reports</h2>
          <p className="mt-1 text-[12px] text-muted">
            Anyone who can comment can report a suggestion or comment. Staff who manage posts review
            them under Reports.
          </p>
        </div>
        <Checkbox
          checked={data.reportNotify}
          disabled={save.isPending}
          onChange={(reportNotify) => save.mutate({ reportNotify })}
        >
          Notify people who manage posts when something is reported
        </Checkbox>
        <ErrorText error={errorFor("reportNotify")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Cooldowns</h2>
          <p className="mt-1 text-[12px] text-muted">
            Make people wait before they post another suggestion or comment. Guests are counted by
            network. Roles with the Skip cooldowns permission never wait.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <div className="flex w-56 flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Between suggestions</span>
            <Select
              label="Between suggestions"
              value={String(data.postCooldownSeconds)}
              options={cooldownOptions(data.postCooldownSeconds)}
              disabled={save.isPending}
              onChange={(value) => save.mutate({ postCooldownSeconds: Number(value) })}
            />
          </div>
          <div className="flex w-56 flex-col gap-1.5">
            <span className="px-1 text-[11px] text-muted">Between comments</span>
            <Select
              label="Between comments"
              value={String(data.commentCooldownSeconds)}
              options={cooldownOptions(data.commentCooldownSeconds)}
              disabled={save.isPending}
              onChange={(value) => save.mutate({ commentCooldownSeconds: Number(value) })}
            />
          </div>
        </div>
        <ErrorText error={errorFor("postCooldownSeconds", "commentCooldownSeconds")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Visitor guide</h2>
          <p className="mt-1 text-[12px] text-muted">
            A short card on the board explains how to post, vote, and follow suggestions. Each
            visitor can dismiss it, and the team never sees it.
          </p>
        </div>
        <Checkbox
          checked={data.visitorGuide}
          disabled={save.isPending}
          onChange={(visitorGuide) => save.mutate({ visitorGuide })}
        >
          Show first-time visitors how it works
        </Checkbox>
        <ErrorText error={errorFor("visitorGuide")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Online indicators</h2>
          <p className="mt-1 text-[12px] text-muted">
            People can choose to show a green dot on their picture while they're on the site. It's
            off for everyone until they turn it on from their account page.
          </p>
        </div>
        <Checkbox
          checked={data.onlineIndicators}
          disabled={save.isPending}
          onChange={(onlineIndicators) => save.mutate({ onlineIndicators })}
        >
          Let people show when they're online
        </Checkbox>
        <ErrorText error={errorFor("onlineIndicators")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Year in review</h2>
          <p className="mt-1 text-[12px] text-muted">
            Signed-in people can see a private recap of each year: what they suggested, the votes
            they got, and what shipped. This year's recap opens from 1 November to 31 December for
            people who took part before 1 November, with a link in the account menu. Earlier years
            stay open on the Account page.
          </p>
        </div>
        <Checkbox
          checked={data.recapEnabled}
          disabled={save.isPending}
          onChange={(recapEnabled) => save.mutate({ recapEnabled })}
        >
          Offer a yearly recap
        </Checkbox>
        <ErrorText error={errorFor("recapEnabled")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Closed suggestions</h2>
          <p className="mt-1 text-[12px] text-muted">
            Locked suggestions stay visible and can still get votes. Staff who can edit posts can
            still comment, and reopening one unlocks it.
          </p>
        </div>
        <Checkbox
          checked={data.lockClosedComments}
          disabled={save.isPending}
          onChange={(lockClosedComments) => save.mutate({ lockClosedComments })}
        >
          Lock comments when a suggestion is closed
        </Checkbox>
        <ErrorText error={errorFor("lockClosedComments")} />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Auto-archive</h2>
          <p className="mt-1 text-[12px] text-muted">
            Archive suggestions a set number of days after they reach a complete or closed status.
            Archived suggestions leave the boards and roadmap, but their links still work and staff
            can find them under Archived.
          </p>
        </div>
        <Checkbox
          checked={archiving}
          disabled={save.isPending || (!archiving && !validDays)}
          onChange={async (on) => {
            const next = on ? parsed : 0;
            if (await confirmChange(autoArchiveChange(next, data.autoArchiveDays))) {
              save.mutate({ autoArchiveDays: next });
            }
          }}
        >
          Archive finished suggestions automatically
        </Checkbox>
        <form
          className="flex items-center gap-2 pl-1"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!validDays) return;
            if (await confirmChange(autoArchiveChange(parsed, data.autoArchiveDays))) {
              save.mutate({ autoArchiveDays: parsed });
            }
          }}
        >
          <span className="text-[12px] text-muted">After</span>
          <input
            type="number"
            className="input h-8 w-20"
            aria-label="Days before archiving"
            min={1}
            max={AUTO_ARCHIVE_MAX_DAYS}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <span className="text-[12px] text-muted">days</span>
          {archiving && (
            <button
              type="submit"
              className="btn-ghost h-8 px-3"
              disabled={save.isPending || !validDays || parsed === data.autoArchiveDays}
            >
              Save
            </button>
          )}
        </form>
        <ErrorText error={errorFor("autoArchiveDays")} />
      </section>
    </>
  );
}
