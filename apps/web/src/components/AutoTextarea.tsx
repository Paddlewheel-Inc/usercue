import { type RefObject, type TextareaHTMLAttributes, useLayoutEffect, useRef } from "react";

export function AutoTextarea({
  value,
  className = "",
  inputRef,
  ...props
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "rows"> & {
  value: string;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = inputRef ?? own;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value, ref]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      className={`block resize-none overflow-hidden ${className}`}
      {...props}
    />
  );
}
