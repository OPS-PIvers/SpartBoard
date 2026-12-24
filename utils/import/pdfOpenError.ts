export const PDF_UNOPENABLE =
  'This PDF can’t be opened. Save a new copy and try again.';

const PDF_OPEN_ERRORS = new Set([
  'FormatError',
  'InvalidPDFException',
  'PasswordException',
  'UnknownErrorException',
]);

export async function openedPdf<T>(opening: Promise<T>): Promise<T> {
  try {
    return await opening;
  } catch (err) {
    if (err instanceof Error && PDF_OPEN_ERRORS.has(err.name))
      throw new Error(PDF_UNOPENABLE, { cause: err });
    throw err;
  }
}
