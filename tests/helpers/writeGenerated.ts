import { writeFileSync } from 'fs';
import { format, resolveConfig } from 'prettier';

export async function writeGenerated(file: string, text: string) {
  const config = await resolveConfig(file);
  writeFileSync(file, await format(text, { ...config, filepath: file }));
}
