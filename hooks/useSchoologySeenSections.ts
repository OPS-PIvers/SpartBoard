import { useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { LtiLinkKind } from '@/utils/ltiCourseLinks';

export interface SchoologySeenSection {
  contextId: string;
  contextTitle: string | null;
  sessionId: string;
  kind: LtiLinkKind;
}

export function useSchoologySeenSections(
  teacherUid: string | null | undefined
): SchoologySeenSection[] {
  const [state, setState] = useState<{
    uid: string | null;
    sections: SchoologySeenSection[];
  }>({ uid: null, sections: [] });

  useEffect(() => {
    if (!teacherUid) return;
    const ref = collection(db, 'users', teacherUid, 'lti_seen_sections');
    const unsub = onSnapshot(
      ref,
      (snap) => {
        const list = snap.docs
          .map((d): SchoologySeenSection => {
            const data = d.data() as Partial<SchoologySeenSection>;
            return {
              contextId:
                typeof data.contextId === 'string' ? data.contextId : d.id,
              contextTitle:
                typeof data.contextTitle === 'string'
                  ? data.contextTitle
                  : null,
              sessionId:
                typeof data.sessionId === 'string' ? data.sessionId : '',
              kind: data.kind === 'va' ? 'va' : 'quiz',
            };
          })
          // A section with no usable sessionId can't satisfy the trust anchor,
          // so it can't be linked — drop it from the actionable inventory.
          .filter((s) => !!s.sessionId);
        setState({ uid: teacherUid, sections: list });
      },
      () => setState({ uid: teacherUid, sections: [] })
    );
    return unsub;
  }, [teacherUid]);

  return teacherUid && state.uid === teacherUid ? state.sections : [];
}
