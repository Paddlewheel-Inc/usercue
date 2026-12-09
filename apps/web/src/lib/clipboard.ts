/**
 * Copies text, or shows it in a prompt to copy by hand when the browser will not. On a site
 * served over plain HTTP `navigator.clipboard` is missing, so the call throws before it returns
 * a promise: awaiting it inside `try` catches both that and a refused write.
 */
export async function copyOrPrompt(text: string, promptLabel: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt(promptLabel, text);
    return false;
  }
}
