export interface GoogleClassroomCourse {
  id: string;
  name: string;
  section?: string;
}

const COURSES_PAGE_SIZE = 100;

const MAX_COURSE_PAGES = 25;

const COURSES_API_TIMEOUT_MS = 10000;

export async function listTeacherCourses(
  accessToken: string
): Promise<GoogleClassroomCourse[]> {
  const all: GoogleClassroomCourse[] = [];
  let pageToken: string | undefined;
  let pages = 0;
  do {
    const qs = new URLSearchParams({
      teacherId: 'me',
      courseStates: 'ACTIVE',
      pageSize: String(COURSES_PAGE_SIZE),
    });
    if (pageToken) qs.set('pageToken', pageToken);
    let res: Response;
    try {
      res = await fetch(
        `https://classroom.googleapis.com/v1/courses?${qs.toString()}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(COURSES_API_TIMEOUT_MS),
        }
      );
    } catch (fetchErr) {
      if (
        (fetchErr instanceof DOMException || fetchErr instanceof Error) &&
        (fetchErr.name === 'TimeoutError' || fetchErr.name === 'AbortError')
      ) {
        throw new Error(
          'Timed out loading your Google Classroom courses. Please try again.',
          { cause: fetchErr }
        );
      }
      throw fetchErr;
    }
    if (!res.ok) {
      throw new Error(`Classroom API returned ${res.status}`);
    }
    const data = (await res.json()) as {
      courses?: GoogleClassroomCourse[];
      nextPageToken?: string;
    };
    for (const c of data.courses ?? []) all.push(c);
    pageToken = data.nextPageToken;
    pages += 1;
  } while (pageToken && pages < MAX_COURSE_PAGES);
  return all;
}
