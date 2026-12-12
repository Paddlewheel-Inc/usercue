import { useRef, useState } from "react";
import { SectionHead } from "../../components/SectionHead";
import { ErrorText } from "../../components/ui";
import { UPLOAD_FAILED, uploadImage } from "../../lib/api";
import { useAppIcon, useSaveAppIcon } from "../../lib/customize";

export function AppIconSettings() {
  const { data } = useAppIcon();
  const save = useSaveAppIcon();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  async function pick(file: File) {
    setBusy(true);
    setError(null);
    try {
      const url = await uploadImage(file);
      save.mutate(url, { onError: setError });
    } catch (err) {
      setError(err instanceof Error ? err : new Error(UPLOAD_FAILED));
    } finally {
      setBusy(false);
    }
  }

  const preview = data?.url
    ? `/api/customize/app-icon/192.png?v=${data.version}`
    : "/pwa-192x192.png";

  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="App icon">
        The icon people see when they install the site on a phone or computer, or add it to a home
        screen. Use a square PNG, at least 192 by 192 pixels. 512 by 512 works best.
      </SectionHead>
      <div className="flex items-center gap-3">
        <span className="inline-flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-hover">
          <img src={preview} alt="" className="size-full object-cover" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[12px] text-muted">Icon</span>
          <div className="flex items-center gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png"
              aria-label="Upload app icon"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void pick(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              className="btn-quiet h-7 px-2.5"
              disabled={busy || save.isPending}
              onClick={() => input.current?.click()}
            >
              {busy ? "Uploading…" : data?.url ? "Change" : "Add"}
            </button>
            {data?.url && (
              <button
                type="button"
                className="btn-quiet h-7 px-2.5"
                disabled={save.isPending}
                onClick={() => save.mutate("", { onError: setError })}
              >
                Use default
              </button>
            )}
          </div>
        </div>
        <ErrorText error={error} />
      </div>
    </section>
  );
}
