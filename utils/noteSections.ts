export interface NoteSection {
  heading: string | null;
  content: string;
}

const HEADING_RE = /^##\s+(.+?)\s*$/;

export function splitNoteSections(body: string): NoteSection[] {
  const sections: NoteSection[] = [{ heading: null, content: '' }];
  const buffers: string[][] = [[]];
  let inFence = false;
  for (const line of body.split('\n')) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const m = inFence ? null : HEADING_RE.exec(line);
    if (m) {
      sections.push({ heading: m[1], content: '' });
      buffers.push([]);
    } else {
      buffers[buffers.length - 1].push(line);
    }
  }
  return sections.map((s, i) => ({
    ...s,
    content: trimBlankEdges(buffers[i].join('\n')),
  }));
}

function trimBlankEdges(text: string): string {
  return text.replace(/^\s*\n/, '').replace(/\n\s*$/, '');
}

export function noteHeadings(body: string): string[] {
  return splitNoteSections(body)
    .map((s) => s.heading)
    .filter((h): h is string => h !== null);
}
