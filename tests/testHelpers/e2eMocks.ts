interface ClipboardMockWindow extends Window {
  mockWriteText: (text: string) => Promise<void>;
}

export function clipboardWriteTextInitScript(): void {
  const w = window as unknown as ClipboardMockWindow;
  const nav = navigator as { clipboard?: Pick<Clipboard, 'writeText'> };
  if (nav.clipboard) {
    nav.clipboard.writeText = (text: string) => w.mockWriteText(text);
  } else {
    nav.clipboard = {
      writeText: (text: string) => w.mockWriteText(text),
    };
  }
}
