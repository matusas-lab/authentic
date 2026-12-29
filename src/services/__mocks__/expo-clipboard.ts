export const __mockClipboardState = {
  lastText: "" as string,
  shouldThrow: false,
};

export function __resetClipboardMock(): void {
  __mockClipboardState.lastText = "";
  __mockClipboardState.shouldThrow = false;
}

export async function setStringAsync(text: string): Promise<boolean> {
  if (__mockClipboardState.shouldThrow) {
    throw new Error("Clipboard service unavailable");
  }
  __mockClipboardState.lastText = text;
  return true;
}

export async function getStringAsync(): Promise<string> {
  return __mockClipboardState.lastText;
}
