export const isNotebookImportFile = (name: string): boolean =>
  /\.(olf|notebook|spartnb)$/i.test(name.trim());
