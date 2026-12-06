// Paged OneRoster list reads, shared by every ClassLink caller.
import axios from 'axios';
import {
  CLASSLINK_TIMEOUT_MS,
  CLASSLINK_TOTAL_BUDGET_MS,
  getOAuthHeaders,
} from './classlinkShared';

const ONEROSTER_PAGE_LIMIT = 200;
const ONEROSTER_MAX_PAGES = 10;

export const ONEROSTER_BUDGET_ERROR = 'ClassLink read exceeded its time budget';

/** Every page of a OneRoster list endpoint, or null if it ran past the page cap. */
export async function fetchOneRosterPages<T>(
  url: string,
  key: string,
  creds: { classlinkClientId: string; classlinkClientSecret: string },
  // True where an empty first page means "none" (a class with no students), not an outage.
  firstPageMayOmitKey = false,
  // When set, no page is requested once the total ClassLink budget since this time has passed.
  started?: number
): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < ONEROSTER_MAX_PAGES; page += 1) {
    if (
      started !== undefined &&
      Date.now() - started > CLASSLINK_TOTAL_BUDGET_MS
    )
      throw new Error(ONEROSTER_BUDGET_ERROR);
    // OneRoster signs the query string, so the same params go to both.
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
    // A non-JSON body (maintenance page, proxy) is an outage, never an empty roster.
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
