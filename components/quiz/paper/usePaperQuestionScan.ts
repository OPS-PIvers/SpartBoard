import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PaperBatch, QuizData, QuizResponse } from '@/types';
import {
  fetchKeptPages,
  keptPageRefs,
  type KeptPageLoader,
  type KeptPageRef,
} from '@/utils/paperPageFetch';
import {
  paperQuestionRegions,
  type PaperQuestionRegion,
} from '@/utils/paperQuestionRegions';
import { paperSeatOf, type PaperBatchLoader } from './markup/usePaperAnswerBox';
import { paperBubbleEdit, type PaperBubbleEdit } from '@/utils/paperBubbleEdit';

export type ScanView = 'question' | 'page';

/** One page of the open question: its area and the kept page once it loads. */
export interface ScanPage extends PaperQuestionRegion {
  /** `undefined` while loading, null when the page could not load. */
  url: string | null | undefined;
}

export type PaperQuestionScan =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'ready'; pages: ScanPage[]; bubbles: PaperBubbleEdit | null };

const pageKey = (ref: KeptPageRef) =>
  `${ref.responseKey}|${ref.page}|${ref.artifact.id}`;

/** The open answer's part of the student's kept scan page; `off` for online work, missing pages or unplaceable questions. */
export function usePaperQuestionScan(args: {
  enabled: boolean;
  quiz: QuizData;
  response: QuizResponse | undefined;
  responseKey: string | undefined;
  questionId: string | undefined;
  sessionId: string | undefined;
  loadBatch: PaperBatchLoader;
  loadPage: KeptPageLoader;
}): PaperQuestionScan {
  const { enabled, quiz, response, responseKey, questionId, sessionId } = args;
  const seat =
    enabled && response?.paperPages?.length ? paperSeatOf(response) : null;
  const wantBatch = seat?.batchId ?? null;

  const [batches, setBatches] = useState<
    ReadonlyMap<string, PaperBatch | 'missing'>
  >(() => new Map());
  const haveBatch = wantBatch ? batches.get(wantBatch) : undefined;
  const { loadBatch, loadPage } = args;
  useEffect(() => {
    if (!wantBatch || haveBatch !== undefined) return;
    let cancelled = false;
    void loadBatch(wantBatch)
      .catch(() => null)
      .then((batch) => {
        if (cancelled) return;
        setBatches((prev) => new Map(prev).set(wantBatch, batch ?? 'missing'));
      });
    return () => {
      cancelled = true;
    };
  }, [wantBatch, haveBatch, loadBatch]);

  const batch = haveBatch && haveBatch !== 'missing' ? haveBatch : null;
  const seatNo = seat?.seat;
  const regions = useMemo(
    () =>
      batch && seatNo !== undefined && questionId
        ? paperQuestionRegions(quiz, batch, seatNo, questionId)
        : [],
    [batch, seatNo, questionId, quiz]
  );
  const bubbles = useMemo(
    () =>
      batch && seatNo !== undefined && questionId
        ? paperBubbleEdit(quiz, batch, seatNo, questionId)
        : null,
    [batch, seatNo, questionId, quiz]
  );
  const refs = useMemo(
    () =>
      response && responseKey && regions.length
        ? keptPageRefs(
            response,
            responseKey,
            regions.map((r) => r.page)
          )
        : [],
    [response, responseKey, regions]
  );

  const [urls, setUrls] = useState<ReadonlyMap<string, string | null>>(
    () => new Map()
  );
  const requested = useRef(new Set<string>());
  const made = useRef<string[]>([]);
  const live = useRef(false);
  useEffect(() => {
    const list = made.current;
    const asked = requested.current;
    live.current = true;
    return () => {
      live.current = false;
      for (const url of list.splice(0)) URL.revokeObjectURL(url);
      asked.clear();
    };
  }, []);
  const request = useCallback(
    (wanted: readonly KeptPageRef[]) => {
      if (!sessionId) return;
      const queue = wanted.filter((r) => !requested.current.has(pageKey(r)));
      if (queue.length === 0) return;
      for (const r of queue) requested.current.add(pageKey(r));
      void fetchKeptPages(sessionId, queue, loadPage, (ref, blob) => {
        if (!live.current) return;
        const url = blob ? URL.createObjectURL(blob) : null;
        if (url) made.current.push(url);
        setUrls((prev) => new Map(prev).set(pageKey(ref), url));
      });
    },
    [sessionId, loadPage]
  );
  useEffect(() => {
    request(refs);
  }, [refs, request]);

  if (!seat || !questionId) return { status: 'off' };
  if (haveBatch === undefined) return { status: 'loading' };
  const pages: ScanPage[] = [];
  for (const region of regions) {
    const ref = refs.find((r) => r.page === region.page);
    if (!ref) continue;
    const k = pageKey(ref);
    pages.push({
      ...region,
      url: urls.has(k) ? (urls.get(k) ?? null) : undefined,
    });
  }
  return pages.length ? { status: 'ready', pages, bubbles } : { status: 'off' };
}
