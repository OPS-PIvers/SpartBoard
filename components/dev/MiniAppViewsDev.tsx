// DEV-only: Mini Apps' monitor, student and Try as student screens on sample data, for the Playground.

import React, { useState } from 'react';
import type {
  MiniAppAnswerKey,
  MiniAppManifest,
  MiniAppSession,
  PublishedMiniAppResult,
} from '@/types';
import { MiniAppSubmissionsMonitor } from '@/components/widgets/MiniApp/components/MiniAppSubmissionsMonitor';
import { MiniAppTryAsStudent } from '@/components/widgets/MiniApp/components/MiniAppTryAsStudent';
import {
  MiniAppResultsView,
  type MiniAppAttemptView,
  type MiniAppResultRow,
} from '@/components/widgets/MiniApp/components/MiniAppResultsView';
import { AssignmentPageViews } from '@/components/common/library/assigned/AssignmentPageViews';
import { AppViewer } from '@/components/miniApp/MiniAppStudentApp';
import { MiniAppPublishedResults } from '@/components/miniApp/MiniAppPublishedResults';
import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';

const NOW = Date.now();
const MIN = 60_000;
const noop = (): void => undefined;

const TITLE = 'Fraction Pizza';

// The same five questions the Results sample grades.
const MANIFEST: MiniAppManifest = {
  questions: [
    { id: 'q1', type: 'mc', prompt: 'Which fraction is larger?' },
    { id: 'q2', type: 'numeric', prompt: '3/4 of 20' },
    { id: 'q3', type: 'tf', prompt: '2/4 equals 1/2' },
    { id: 'q4', type: 'short', prompt: 'Name the top number' },
    { id: 'q5', type: 'other', prompt: 'Build a pizza with 3/8 pepperoni' },
  ],
};

const ANSWER_KEY: MiniAppAnswerKey = {
  questions: {
    q1: { correct: '3/4' },
    q2: { correct: 15 },
    q3: { correct: 'true' },
    q4: { accepted: ['numerator'] },
  },
};

// A student-ready app: five questions, a pizza to build and a Submit button.
const HTML = `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}
body{margin:0;font-family:Lexend,system-ui,sans-serif;background:#fff7ed;color:#1e293b}
header{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;background:#fff;border-bottom:1px solid #fed7aa}
h1{margin:0;font-size:22px}
.steps{font-size:14px;color:#9a3412;font-weight:600}
main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:20px;padding:20px 24px;max-width:1080px;margin:0 auto}
@media (max-width:760px){main{grid-template-columns:1fr}}
.q{background:#fff;border:1px solid #fde2c4;border-radius:14px;padding:14px 16px;margin-bottom:12px}
.q p{margin:0 0 10px;font-weight:600}
.opts{display:flex;gap:8px;flex-wrap:wrap}
.opt{padding:8px 14px;border:2px solid #e2e8f0;border-radius:10px;background:#fff;font:inherit;cursor:pointer}
.opt.on{border-color:#ea580c;background:#fff7ed;color:#9a3412;font-weight:700}
input{font:inherit;padding:8px 12px;border:2px solid #e2e8f0;border-radius:10px;width:140px}
.card{background:#fff;border:1px solid #fde2c4;border-radius:14px;padding:16px;text-align:center}
.card h2{margin:0 0 8px;font-size:16px}
svg{width:220px;height:220px}
.slice{stroke:#fff;stroke-width:3;cursor:pointer}
.count{margin-top:8px;font-weight:700;color:#9a3412}
button.submit{margin-top:8px;width:100%;padding:14px;border:0;border-radius:12px;background:#2d3f89;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer}
</style></head><body>
<header><h1>Fraction Pizza</h1><span class="steps">4 of 5 answered</span></header>
<main><section>
<div class="q"><p>1. Which fraction is larger?</p><div class="opts"><button class="opt">2/3</button><button class="opt on">3/4</button><button class="opt">5/8</button></div></div>
<div class="q"><p>2. What is 3/4 of 20?</p><input id="a2" value="15"></div>
<div class="q"><p>3. True or false: 2/4 equals 1/2.</p><div class="opts"><button class="opt on">True</button><button class="opt">False</button></div></div>
<div class="q"><p>4. What is the top number of a fraction called?</p><input id="a4" value="numerator"></div>
<div class="q"><p>5. Put pepperoni on 3 of the 8 slices.</p><div class="opts"><button class="opt">Clear pizza</button></div></div>
</section>
<aside><div class="card"><h2>Your pizza</h2>
<svg viewBox="-110 -110 220 220" id="pizza"></svg>
<div class="count" id="count">2 of 8 slices</div></div>
<button class="submit" data-spart-submit>Submit</button></aside></main>
<script>
var on=[1,4];var svg=document.getElementById('pizza');
function draw(){svg.innerHTML='';for(var i=0;i<8;i++){var a=i*Math.PI/4,b=(i+1)*Math.PI/4;
var p=document.createElementNS('http://www.w3.org/2000/svg','path');
p.setAttribute('d','M0 0 L'+100*Math.cos(a)+' '+100*Math.sin(a)+' A100 100 0 0 1 '+100*Math.cos(b)+' '+100*Math.sin(b)+' Z');
p.setAttribute('class','slice');p.setAttribute('fill',on.indexOf(i)>=0?'#dc2626':'#fbbf24');
(function(n){p.onclick=function(){var k=on.indexOf(n);k>=0?on.splice(k,1):on.push(n);draw();};})(i);svg.appendChild(p);}
document.getElementById('count').textContent=on.length+' of 8 slices';}
draw();
document.querySelectorAll('.opts').forEach(function(g){g.querySelectorAll('.opt').forEach(function(b){b.onclick=function(){g.querySelectorAll('.opt').forEach(function(x){x.classList.remove('on')});b.classList.add('on');};});});
document.querySelector('[data-spart-submit]').onclick=function(){
  if(!window.SpartBoard)return;
  SpartBoard.submit({items:[{id:'q1',answer:'3/4'},{id:'q2',answer:Number(document.getElementById('a2').value)},{id:'q3',answer:'true'},{id:'q4',answer:document.getElementById('a4').value},{id:'q5',answer:on.length+' of 8 slices'}]});
};
</script></body></html>`;

const SESSION: MiniAppSession = {
  id: 'pg-miniapp-session',
  appId: 'pg-fraction-pizza',
  appTitle: TITLE,
  appHtml: HTML,
  teacherUid: 'pg-teacher',
  assignmentName: 'Fractions check, period 3',
  status: 'active',
  createdAt: NOW - 50 * MIN,
  classIds: ['pg-p3', 'pg-p5'],
  submissionsEnabled: true,
  mode: 'submissions',
  resultsVersion: 2,
  attemptLimit: 3,
  manifest: MANIFEST,
};

const NAMES: Array<[string, string]> = [
  ['Ava', 'Martinez'],
  ['Benjamin', 'Okonkwo-Larsen'],
  ['Chloe', 'Nguyen'],
  ['Diego', 'Ramos'],
  ['Elena', 'Fitzgerald-Whitaker'],
  ['Farah', 'Siddiqui'],
  ['Gabriel', 'Moreau'],
  ['Hiroshi', 'Tanaka'],
  ['Isla', 'MacLeod'],
  ['J', 'Ng'],
  ['Kofi', 'Mensah'],
  ['Lena', 'Novak'],
  ['Marcus', 'Bell'],
  ['Nadia', 'Petrova'],
  ['Owen', 'Fischer'],
  ['Paloma', 'Reyes'],
  ['Quinn', 'Harper'],
  ['Rania', 'Haddad'],
  ['Samuel', 'Achterberg-Montgomery'],
  ['Tala', 'Begay'],
  ['Uma', 'Krishnan'],
  ['Victor', 'Lindgren'],
  ['Wren', 'Castellano'],
  ['서연', '김'],
  ['Zara', 'Ahmed'],
];

const NAME_MAP = new Map<string, StudentName>(
  NAMES.map(([givenName, familyName], i) => [
    `pg-sub-${i + 1}`,
    { givenName, familyName },
  ])
);

const ANSWERS = ['3/4', 15, 'true', 'numerator', '3 of 8 slices'];
const MISSES = ['2/3', 12, 'false', 'denominator', '2 of 8 slices'];

// 18 of 25 submitted; the rest show under Not started.
const SUBMISSIONS = NAMES.slice(0, 18).map((_, i) => {
  const items = MANIFEST.questions.map((q, n) => {
    const right = (i * 3 + n * 5) % 7 > [-1, 0, 1, 2][i % 4];
    return {
      id: q.id,
      answer: right ? ANSWERS[n] : MISSES[n],
      ...(q.type === 'other' ? {} : { correct: right }),
    };
  });
  const score = items.filter((item) => item.correct === true).length;
  return {
    id: `pg-sub-${i + 1}`,
    submittedAt: NOW - (40 - i * 2) * MIN,
    payload: { items, score, maxScore: 4, timeSpentSeconds: 240 + i * 17 },
  };
});

// Scored attempts per student: a few took the app again.
const attemptCountOf = (i: number): number =>
  i % 5 === 0 ? 3 : i % 3 === 0 ? 2 : 1;

const ROWS: MiniAppResultRow[] = SUBMISSIONS.map((sub, i) => ({
  id: sub.id,
  name: formatStudentName(NAME_MAP.get(sub.id)),
  attemptCount: attemptCountOf(i),
  best: {
    score: sub.payload.score,
    maxScore: sub.payload.maxScore,
    attemptNo: attemptCountOf(i),
    gradedBy: 'server',
    items: sub.payload.items
      .filter((item) => item.correct !== undefined)
      .map((item) => ({
        id: item.id,
        correct: item.correct === true,
        by: 'server',
      })),
  },
  lastSubmittedAt: sub.submittedAt,
  doneOnly: false,
}));

const attemptsFor = (rowId: string): Promise<MiniAppAttemptView[]> => {
  const i = SUBMISSIONS.findIndex((sub) => sub.id === rowId);
  if (i < 0) return Promise.resolve([]);
  const sub = SUBMISSIONS[i];
  const count = attemptCountOf(i);
  return Promise.resolve(
    Array.from({ length: count }, (_, n) => {
      const last = n === count - 1;
      return {
        attemptNo: n + 1,
        submittedAt: sub.submittedAt - (count - 1 - n) * 6 * MIN,
        score: last
          ? sub.payload.score
          : Math.max(0, sub.payload.score - 2 + n),
        maxScore: sub.payload.maxScore,
        gradedBy: 'server' as const,
        ...(last
          ? {
              items: sub.payload.items.map((item) => ({
                id: item.id,
                answer: item.answer,
                correct: item.correct ?? null,
                earned: item.correct === true ? 1 : 0,
                points: item.correct === undefined ? 0 : 1,
              })),
            }
          : {}),
      };
    })
  );
};

/** The teacher's assignment page: Students and Results, as the widget opens it. */
const AssignmentPage: React.FC<{ initial: 'students' | 'results' }> = ({
  initial,
}) => {
  const [view, setView] = useState(initial);
  const pageViews = (
    <AssignmentPageViews
      view={view}
      onView={setView}
      tourWidgetType="miniApp"
    />
  );
  if (view === 'results')
    return (
      <div className="absolute inset-0 z-overlay bg-white">
        <MiniAppResultsView
          title={SESSION.assignmentName}
          rows={ROWS}
          questions={MANIFEST.questions}
          attemptLimit={SESSION.attemptLimit ?? null}
          loadAttempts={attemptsFor}
          onBack={noop}
          onExport={() => Promise.resolve('https://docs.google.com')}
          pageViews={pageViews}
        />
      </div>
    );
  return (
    <MiniAppSubmissionsMonitor
      session={SESSION}
      assignmentName={SESSION.assignmentName}
      submissions={SUBMISSIONS}
      loading={false}
      error={null}
      names={NAME_MAP}
      namesLoading={false}
      namesError={false}
      orgId="orono"
      onClose={noop}
      pageViews={pageViews}
    />
  );
};

export const MiniAppMonitorScene: React.FC = () => (
  <AssignmentPage initial="students" />
);

export const MiniAppResultsScene: React.FC = () => (
  <AssignmentPage initial="results" />
);

/** The assigned app as a student opens it, with I'm Done ready. */
export const MiniAppStudentScene: React.FC = () => (
  <AppViewer session={SESSION} />
);

const PUBLISHED: PublishedMiniAppResult = {
  studentUid: 'pg-sub-2',
  visibility: 'score-responses-and-answers',
  publishedAt: NOW - 10 * MIN,
  score: 3,
  maxScore: 4,
  gradedBy: 'server',
  correctCount: 3,
  gradedCount: 4,
  items: [
    {
      id: 'q1',
      prompt: 'Which fraction is larger?',
      answer: '3/4',
      correct: true,
      correctAnswer: '3/4',
    },
    {
      id: 'q2',
      prompt: '3/4 of 20',
      answer: 12,
      correct: false,
      correctAnswer: '15',
    },
    {
      id: 'q3',
      prompt: '2/4 equals 1/2',
      answer: 'true',
      correct: true,
      correctAnswer: 'True',
    },
    {
      id: 'q4',
      prompt: 'Name the top number',
      answer: 'Numerator',
      correct: true,
      correctAnswer: 'numerator',
    },
    {
      id: 'q5',
      prompt: 'Build a pizza with 3/8 pepperoni',
      answer: '3 of 8 slices',
      correct: null,
    },
  ],
  details: { timeSpentSeconds: 312, levelReached: 4 },
};

/** A student's own results once the teacher shows scores. */
export const MiniAppStudentResultsScene: React.FC = () => (
  <MiniAppPublishedResults appTitle={TITLE} result={PUBLISHED} />
);

/** The editor's Try as student, which runs the app and grades a submit without saving it. */
const TryPreview: React.FC = () => (
  <MiniAppTryAsStudent
    title={TITLE}
    html={HTML}
    manifest={MANIFEST}
    answerKey={ANSWER_KEY}
    onClose={noop}
  />
);

const MiniAppTryDev = { title: 'Try as student', render: TryPreview };
export default MiniAppTryDev;
