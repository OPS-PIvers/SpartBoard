type ProviderInfoLike = { readonly providerId?: string | null };

export function isGoogleSession(
  user:
    | { readonly providerData?: ReadonlyArray<ProviderInfoLike> }
    | null
    | undefined
): boolean {
  return !!user?.providerData?.some((p) => p.providerId === 'google.com');
}
