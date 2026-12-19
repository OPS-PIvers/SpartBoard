export function isTrustedSender(
  sender: chrome.runtime.MessageSender,
  origins: readonly string[]
): boolean {
  return (
    sender.frameId === 0 &&
    typeof sender.origin === 'string' &&
    origins.includes(sender.origin)
  );
}
