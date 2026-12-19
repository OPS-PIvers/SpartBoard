import axios from 'axios';
import {
  CLASSLINK_TIMEOUT_MS,
  CLASSLINK_TOTAL_BUDGET_MS,
  getOAuthHeaders,
} from './classlinkShared';

const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 10;

export const ONEROSTER_BUDGET_ERROR = 'ClassLink read exceeded its time budget';

export async function fetchOneRosterPages<T>(
  url: string,
  key: string,
  creds: { classlinkClientId: string; classlinkClientSecret: string },
  firstPageMayOmitKey = false,
  started?: number
): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < ONEROSTER_MAX_PAGES; page += 1) {
    if (
      started !== undefined &&
      Date.now() - started > CLASSLINK_TOTAL_BUDGET_MS
    )
      throw new Error(ONEROSTER_BUDGET_ERROR);
    const params = {
      limit: String(ONEROSTER_PAGE_LIMIT),
      offset: String(page * ONEROSTER_PAGE_LIMIT),
    };
    const headers = getOAuthHeaders(
      url,
      params,
      'GET',
      creds.classlinkClientId,
      creds.classlinkClientSecret
    );
    const res = await axios.get<Record<string, T[] | undefined>>(url, {
      params,
      headers: { ...headers },
      timeout: CLASSLINK_TIMEOUT_MS,
    });
    const body: unknown = res.data;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('OneRoster page without a list');
    }
    const raw = (body as Record<string, T[] | undefined>)[key];
    if (raw === undefined && (page > 0 || firstPageMayOmitKey)) return out;
    if (!Array.isArray(raw)) throw new Error('OneRoster page without a list');
    const batch = raw;
    out.push(...batch);
    if (batch.length < ONEROSTER_PAGE_LIMIT) return out;
  }
  return null;
}
