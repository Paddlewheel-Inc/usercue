import { type FormEvent, useEffect, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { Select } from "../../components/Select";
import { Checkbox, ErrorText, useToast } from "../../components/ui";
import { useEmailIn, useSaveEmailIn, useTestImap } from "../../lib/emailInQueries";
import { timeAgo } from "../../lib/format";

export function EmailInFilter() {
  const { data } = useEmailIn();
  const save = useSaveEmailIn();
  const toast = useToast();
  const [text, setText] = useState("");

  useEffect(() => {
    if (data) setText(data.allowedAddresses.join("\n"));
  }, [data?.allowedAddresses]);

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

const SECURITY_OPTIONS = [
  { value: "tls", label: "TLS" },
  { value: "starttls", label: "STARTTLS" },
  { value: "none", label: "None (this machine only)" },
] as const;

type Security = (typeof SECURITY_OPTIONS)[number]["value"];

export function ImapSettings() {
  const { data } = useEmailIn();
  const save = useSaveEmailIn();
  const test = useTestImap();
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [host, setHost] = useState("");
  const [port, setPort] = useState("993");
  const [security, setSecurity] = useState<Security>("tls");
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [folder, setFolder] = useState("INBOX");
  const [minutes, setMinutes] = useState("5");

  useEffect(() => {
    if (!data) return;
    setEnabled(data.imap.enabled);
    setHost(data.imap.host);
    setPort(String(data.imap.port));
    setSecurity(data.imap.security);
    setUser(data.imap.user);
    setPass("");
    setFolder(data.imap.folder);
    setMinutes(String(data.imap.interval));
  }, [
    data?.imap.enabled,
    data?.imap.host,
    data?.imap.port,
    data?.imap.security,
    data?.imap.user,
    data?.imap.folder,
    data?.imap.interval,
  ]);

  if (!data) return null;

  const fields = () => ({
    host: host.trim(),
    port: Number(port) || 993,
    security,
    user: user.trim(),
    pass: pass || undefined,
    folder: folder.trim() || "INBOX",
    interval: Math.max(1, Number(minutes) || 5),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate(
      { imap: { ...fields(), enabled } },
      {
        onSuccess: () => {
          setPass("");
          toast({ message: "IMAP settings saved." });
        },
      },
    );
  }

  function check() {
    test.mutate(fields(), {
      onSuccess: (result) => toast({ message: result.message }),
      onError: (error) => toast({ message: error.message, tone: "error" }),
    });
  }

  const last = data.imap.last;

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <SectionHead title="Email in with IMAP">
        Read feedback from a mailbox you already have, without Postbound. UserCue checks the folder
        for unread mail, turns each message into a request, and marks it as read. The password is
        encrypted.
      </SectionHead>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">IMAP server</span>
          <input
            className="input"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="imap.example.com"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Port</span>
          <input
            className="input"
            type="number"
            min={1}
            max={65535}
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="px-1 text-[11px] text-muted">Encryption</span>
        <Select
          label="Encryption"
          value={security}
          options={SECURITY_OPTIONS}
          onChange={(value) => {
            setSecurity(value);
            if (value === "tls" && port === "143") setPort("993");
            if (value !== "tls" && port === "993") setPort("143");
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">User name</span>
          <input
            className="input"
            value={user}
            onChange={(e) => setUser(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Password</span>
          <input
            className="input"
            type="password"
            value={pass}
            onChange={(e) => setPass(e.target.value)}
            autoComplete="new-password"
            placeholder={data.imap.passConfigured ? "Leave blank to keep the current password" : ""}
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Folder</span>
          <input
            className="input"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            spellCheck={false}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="px-1 text-[11px] text-muted">Check every (minutes)</span>
          <input
            className="input"
            type="number"
            min={1}
            max={1440}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
          />
        </label>
      </div>
      {data.imap.enabled && (
        <p className="flex items-start gap-2 px-1 text-[12px] leading-5 text-muted">
          <span
            aria-hidden
            className={`mt-1.5 size-1.5 shrink-0 rounded-full ${
              last ? (last.ok ? "bg-emerald-500" : "bg-rose-500") : "bg-faint"
            }`}
          />
          {last ? `${last.message} ${timeAgo(last.at)}.` : "The mailbox has not been checked yet."}
        </p>
      )}
      <Checkbox checked={enabled} onChange={setEnabled}>
        Check this mailbox for feedback
      </Checkbox>
      <div className="flex items-center gap-2">
        <ErrorText error={save.error} />
        <div className="flex-1" />
        <button
          type="button"
          className="btn-quiet"
          disabled={test.isPending || !host.trim()}
          onClick={check}
        >
          {test.isPending ? "Testing…" : "Test connection"}
        </button>
        <button type="submit" className="btn-primary" disabled={save.isPending}>
          Save
        </button>
      </div>
    </form>
  );
}
