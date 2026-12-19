declare global {
  var __sbOwnShadowRoots: Set<ShadowRoot> | undefined;
}

export function shareOwnRoot(root: ShadowRoot): ShadowRoot {
  const all = (globalThis.__sbOwnShadowRoots ??= new Set());
  for (const old of all) if (!old.host.isConnected) all.delete(old);
  all.add(root);
  return root;
}

export const ownRootsIn = (doc: Document): ShadowRoot[] =>
  [...(globalThis.__sbOwnShadowRoots ?? [])].filter(
    (root) => root.host.isConnected && root.host.ownerDocument === doc
  );
