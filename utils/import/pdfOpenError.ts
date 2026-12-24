export const PDF_UNOPENABLE =
  'This PDF can’t be opened. Save a new copy and try again.';

export const PDF_HAS_PASSWORD =
  'This PDF has a password. Remove it and try again.';

const PDF_OPEN_ERRORS = new Map([
  ['FormatError', PDF_UNOPENABLE],
  ['InvalidPDFException', PDF_UNOPENABLE],
  ['PasswordException', PDF_HAS_PASSWORD],
  ['UnknownErrorException', PDF_UNOPENABLE],
]);

export async function openedPdf<T>(opening: Promise<T>): Promise<T> {
  try {
    return await opening;
  } catch (err) {
    const message =
      err instanceof Error ? PDF_OPEN_ERRORS.get(err.name) : undefined;
    if (message) throw new Error(message, { cause: err });
    throw err;
  }
}
