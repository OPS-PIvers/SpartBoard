const NUMBERED = /^\s*(?:_{2,}\s*)?(\d{1,3})\s*[.)](?!\d)\s*(.*)$/;
const LABELLED =
  /^\s*(?:question|ques|q|#)\s*[.:]?\s*(\d{1,3})\s*[.):]?\s*(.*)$/i;

export interface QuestionOpening {
  number: number;
  text: string;
  labelled?: boolean;
}

export function matchQuestionOpening(line: string): QuestionOpening | null {
  const numbered = NUMBERED.exec(line);
  if (numbered) return { number: Number(numbered[1]), text: numbered[2] };
  const labelled = LABELLED.exec(line);
  if (!labelled) return null;
  return { number: Number(labelled[1]), text: labelled[2], labelled: true };
}
