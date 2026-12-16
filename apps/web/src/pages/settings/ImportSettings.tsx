import {
  FIELD_LIMITS,
  IMPORT_LIMITS,
  LIMITS,
  POST_IMPORT_FIELDS,
  parseAmount,
  parseTimestamp,
  splitList,
} from "@usercue/shared";
import { useState } from "react";
import { ImportTable } from "../../components/ImportTable";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { ApiError } from "../../lib/api";
import {
  type ImportPostRow,
  useBoardForm,
  useBoards,
  useFinishImport,
  useImportPosts,
} from "../../lib/queries";

const POST_LABELS = {
  title: "Title",
  body: "Details",
  status: "Status",
  board: "Board",
  authorName: "Author name",
  authorEmail: "Author email",
  votes: "Votes",
  createdAt: "Created",
  tags: "Tags",
};

export function ImportSettings() {
  const importPosts = useImportPosts();
  const finish = useFinishImport();
  const { data: boards = [] } = useBoards();
  const [board, setBoard] = useState("");
  const { data: form } = useBoardForm(board || undefined);
  const destination = boards.find((item) => item.slug === board)?.name ?? boards[0]?.name;
  const boardFields = board && form?.board === board ? form.fields : [];

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="Import feedback">
        Move over from Canny, Featurebase, Productboard, or any tool that exports CSV or JSON.
        Votes, authors, tags, and dates come along when the file has them.
      </SectionHead>
      <ImportTable
        required="title"
        noun="posts"
        fields={POST_IMPORT_FIELDS}
        labels={POST_LABELS}
        weigh={(row: ImportPostRow) => row.votes}
        extraFields={boardFields.map((field) => ({ key: String(field.id), label: field.label }))}
        extraTitle={
          <div className="flex flex-col gap-1.5 border-t pt-3">
            <span className="px-1 text-[11px] text-muted">Board fields</span>
            <Select
              disabled={importPosts.isPending}
              label="Board for fields"
              value={board}
              onChange={setBoard}
              options={[
                { value: "", label: "Don’t fill in board fields" },
                ...boards.map((item) => ({ value: item.slug, label: item.name })),
              ]}
            />
            <p className="px-1 text-[12px] text-muted">
              {destination ? (
                <>
                  Rows without a board go to <strong>{destination}</strong>.{" "}
                </>
              ) : (
                ""
              )}
              Rows that name a board use the board in the file.
            </p>
            {board && (
              <p className="px-1 text-[12px] text-muted">
                {boardFields.length
                  ? "Answers are saved on this board only. Leave a field on Not in file to keep it empty."
                  : form
                    ? "This board has no fields."
                    : "Loading…"}
              </p>
            )}
          </div>
        }
        toRow={(values, extra): ImportPostRow | null => {
          const title = values.title.trim().slice(0, LIMITS.title);
          if (!title) return null;
          return {
            title,
            body: values.body.slice(0, LIMITS.body),
            status: values.status.trim().slice(0, 80),
            board: values.board.trim().slice(0, 80),
            authorName: values.authorName.trim().slice(0, LIMITS.name),
            authorEmail: values.authorEmail.trim().slice(0, 200),
            votes: Math.min(IMPORT_LIMITS.votes, parseAmount(values.votes)),
            createdAt: parseTimestamp(values.createdAt),
            tags: splitList(values.tags)
              .slice(0, 20)
              .map((tag) => tag.slice(0, 80)),
            ...(Object.keys(extra).length
              ? {
                  fields: Object.fromEntries(
                    Object.entries(extra).map(([key, value]) => [
                      key,
                      value.slice(0, FIELD_LIMITS.longText + 100),
                    ]),
                  ),
                }
              : {}),
          };
        }}
        send={async (rows, importId, offset) => {
          const batch = {
            rows,
            importId,
            offset,
            board: board || undefined,
          };
          const result = await importPosts.mutateAsync(batch).catch((error) => {
            if (error instanceof ApiError && error.code === "legacy_import") {
              if (confirm(error.message))
                return importPosts.mutateAsync({ ...batch, confirmLegacy: true });
              throw new Error("Import stopped. Earlier batches are still saved.");
            }
            throw error;
          });
          return {
            imported: result.created,
            skipped: result.skipped,
            invalid: result.invalidAnswers,
          };
        }}
        onFinished={(count) => finish.mutate(count)}
      />
    </section>
  );
}
