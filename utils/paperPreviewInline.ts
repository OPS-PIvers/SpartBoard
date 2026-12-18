const BLOB_SRC = /(src=")(blob:[^"]+)(")/g;

export const blobUrlsOf = (doc: string): string[] =>
  [...doc.matchAll(BLOB_SRC)].map((m) => m[2]);

export const inlineBlobUrls = (
  doc: string,
  data: ReadonlyMap<string, string>
): string =>
  doc.replace(
    BLOB_SRC,
    (_m, a: string, u: string, b: string) => `${a}${data.get(u) ?? ''}${b}`
  );
