export async function copyText(
  text: string,
  onError?: (err: unknown) => void
): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    onError?.(err);
    return false;
  }
}
