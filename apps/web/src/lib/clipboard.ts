export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function copyOrPrompt(text: string, promptLabel: string): Promise<boolean> {
  if (await copyText(text)) return true;
  window.prompt(promptLabel, text);
  return false;
}
