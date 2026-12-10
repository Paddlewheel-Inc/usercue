import { LIMITS } from "@usercue/shared";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { uploadImage } from "../lib/api";
import { useLinkPreview, useSaveLinkPreview } from "../lib/queries";
import { ErrorText } from "./ui";

export function LinkPreviewDialog({ postId, onClose }: { postId: number; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error } = useLinkPreview(postId);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="link-preview-title"
      className="card m-auto w-[min(30rem,calc(100%-1.5rem))] animate-rise p-4 text-fg backdrop:bg-black/40"
      onClose={onClose}
    >
      <p id="link-preview-title" className="text-[13px] font-medium">
        Link preview
      </p>
      <p className="mt-1 mb-3 text-[12px] text-muted">
        What people see when this post is shared. 1200 by 630 images work best.
      </p>
      <ErrorText error={error} />
      {data && <Editor postId={postId} saved={data} onClose={onClose} />}
    </dialog>
  );
}

function Editor({
  postId,
  saved,
  onClose,
}: {
  postId: number;
  saved: { title: string; image: string; postTitle: string; public: boolean };
  onClose: () => void;
}) {
  const [title, setTitle] = useState(saved.title);
  const [image, setImage] = useState(saved.image);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<Error | null>(null);
  const save = useSaveLinkPreview(postId);
  const shown = image || `/api/og/post/${postId}.png`;

  async function pick(file: File) {
    setUploading(true);
    setUploadError(null);
    try {
      setImage(await uploadImage(file));
    } catch (error) {
      setUploadError(error as Error);
    } finally {
      setUploading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({ title, image }, { onSuccess: onClose });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <figure className="overflow-hidden rounded-2xl bg-hover">
        {(image || saved.public) && (
          <img src={shown} alt="" className="aspect-[1200/630] w-full object-cover" />
        )}
        <figcaption className="px-3 py-2 text-[13px] font-medium">
          {title.trim() || saved.postTitle}
        </figcaption>
      </figure>
      {!saved.public && (
        <p className="text-[12px] text-muted">
          This post isn't public, so shared links show your site preview until it is.
        </p>
      )}
      <input
        className="input"
        aria-label="Preview title"
        placeholder={saved.postTitle}
        maxLength={LIMITS.title}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn-ghost h-8 cursor-pointer px-3">
          {uploading ? "Uploading…" : "Upload image"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif"
            className="sr-only"
            disabled={uploading}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void pick(file);
              event.target.value = "";
            }}
          />
        </label>
        {image && (
          <button type="button" className="btn-quiet h-8 px-3" onClick={() => setImage("")}>
            Use the default image
          </button>
        )}
      </div>
      <ErrorText error={uploadError ?? save.error} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-quiet h-8 px-3" onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn-primary h-8 px-4"
          disabled={uploading || save.isPending}
        >
          Save
        </button>
      </div>
    </form>
  );
}
