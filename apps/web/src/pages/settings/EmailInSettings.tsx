import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText, useToast } from "../../components/ui";
import { useEmailIn, useSaveEmailIn } from "../../lib/emailInQueries";

export function EmailInFilter() {
  const { data } = useEmailIn();
  const save = useSaveEmailIn();
  const toast = useToast();
  const [text, setText] = useState("");

  useEffect(() => {
    if (data) setText(data.allowedAddresses.join("\n"));
  }, [data]);

  if (!data) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    const allowedAddresses = text
      .split(/[\s,;]+/)
      .map((item) => item.trim())
      .filter(Boolean);
    save.mutate(
      { allowedAddresses },
      { onSuccess: () => toast({ message: "Accepted addresses saved." }) },
    );
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Accepted addresses">
        Only turn mail sent to these addresses into feedback. Use a full address like
        support@example.com, or just the part before the @ to match it on any domain. Leave empty to
        accept every address.
      </SectionHead>
      <textarea
        className="input h-auto min-h-20 resize-none rounded-2xl py-2.5 leading-5"
        rows={3}
        value={text}
        placeholder={"feedback@example.com\nideas"}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}
