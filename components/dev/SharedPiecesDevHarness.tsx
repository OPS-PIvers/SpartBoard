// `/shared-pieces-dev`: the round 2 shared pieces (Select, Popover, SettingsRow, Spinner) in panels like the app's, for review screenshots.
import React, { useState } from 'react';
import { Select } from '@/components/common/Select';
import { Popover } from '@/components/common/Popover';
import { SettingsRow } from '@/components/common/SettingsRow';
import { Spinner } from '@/components/common/Spinner';
import { Button } from '@/components/common/Button';
import { AppPickersSwitch } from '@/components/common/AppPickersSwitch';

const CLASSES = [
  { value: 'p1', label: 'Period 1 Biology' },
  { value: 'p2', label: 'Period 2 Biology' },
  { value: 'p4', label: 'Period 4 AP Environmental Science' },
];

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section className="rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="mb-4 text-base font-bold text-slate-800">{title}</h2>
    {children}
  </section>
);

const Dropdowns: React.FC = () => {
  const [cls, setCls] = useState('p1');
  const [sort, setSort] = useState('last');
  const [size, setSize] = useState('md');
  const [dark, setDark] = useState('all');
  return (
    <Panel title="Dropdown">
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Class" value={cls} onChange={setCls} options={CLASSES} />
        <Select
          label="Due"
          value=""
          onChange={() => undefined}
          placeholder="Select a day"
          options={[
            { value: 'fri', label: 'Friday' },
            { value: 'mon', label: 'Monday' },
          ]}
          error="Select a due day."
        />
        <Select
          label="Text size"
          value={size}
          onChange={setSize}
          size="sm"
          hint="Students can change this."
          options={[
            { value: 'sm', label: 'Small' },
            { value: 'md', label: 'Medium' },
            { value: 'lg', label: 'Large' },
          ]}
        />
        <Select
          label="Folder"
          value="none"
          onChange={() => undefined}
          disabled
          options={[{ value: 'none', label: 'No folder' }]}
        />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        {(['xs', 'sm', 'md', 'lg'] as const).map((s) => (
          <Select
            key={s}
            aria-label={`Size ${s}`}
            size={s}
            className="w-44"
            value={cls}
            onChange={setCls}
            options={CLASSES}
          />
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
        <span className="text-sm font-bold text-slate-700">32 students</span>
        <Select
          look="quiet"
          size="sm"
          aria-label="Sort by"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'last', label: 'Last name' },
            { value: 'score', label: 'Score' },
            { value: 'submitted', label: 'Submitted' },
          ]}
        />
      </div>
      <div className="mt-4 flex items-center gap-3 rounded-xl bg-slate-800 p-3">
        <span className="text-sm font-semibold text-slate-200">Show</span>
        <Select
          look="dark"
          size="sm"
          className="w-48"
          aria-label="Show"
          value={dark}
          onChange={setDark}
          options={[
            { value: 'all', label: 'All students' },
            { value: 'working', label: 'Working' },
            { value: 'submitted', label: 'Submitted' },
          ]}
        />
      </div>
    </Panel>
  );
};

const Rows: React.FC = () => {
  const [score, setScore] = useState(true);
  const [shuffle, setShuffle] = useState(false);
  const [answers, setAnswers] = useState('end');
  const [attempts, setAttempts] = useState('1');
  return (
    <Panel title="Settings row">
      <div>
        <SettingsRow
          divided
          label="Show score at the end"
          toggle={{ checked: score, onChange: setScore }}
        />
        <SettingsRow
          divided
          label="Shuffle questions"
          hint="Each student gets a new order."
          toggle={{ checked: shuffle, onChange: setShuffle }}
        />
        <SettingsRow
          divided
          label="Show answers"
          choice={{
            value: answers,
            onChange: setAnswers,
            options: [
              { value: 'off', label: 'Off' },
              { value: 'each', label: 'After each' },
              { value: 'end', label: 'At the end' },
            ],
          }}
        />
        <SettingsRow divided label="Attempts">
          {(id) => (
            <Select
              id={id}
              size="sm"
              className="w-28"
              value={attempts}
              onChange={setAttempts}
              options={['1', '2', '3', 'Unlimited'].map((v) => ({
                value: v,
                label: v,
              }))}
            />
          )}
        </SettingsRow>
        <SettingsRow
          divided
          disabled
          label="Read questions aloud"
          hint="Signed-in students only."
          toggle={{ checked: false, onChange: () => undefined }}
        />
      </div>
    </Panel>
  );
};

const Popovers: React.FC = () => (
  <Panel title="Popover">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Popover
        label="Device details"
        trigger="Device details"
        align="start"
        width={280}
        open
        triggerClassName="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
      >
        <div className="space-y-1 text-sm text-slate-700">
          <p className="font-bold text-slate-800">Rivera-Castellanos, Ana</p>
          <p>Left the page 2 times</p>
          <p>Pasted text once</p>
        </div>
      </Popover>
      <Popover
        label="Attempts"
        trigger="Attempt 2 of 3"
        width={240}
        triggerClassName="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700 hover:bg-slate-200"
      >
        <p className="text-sm text-slate-700">Final score: Highest</p>
      </Popover>
    </div>
    <div className="h-36" />
  </Panel>
);

const Spinners: React.FC = () => (
  <Panel title="Loader">
    <div className="flex flex-wrap items-center gap-5">
      {(['xxs', 'xs', 'sm', 'md', 'ml', 'lg', 'xl'] as const).map((s) => (
        <Spinner key={s} size={s} tone="muted" />
      ))}
      <Spinner size="md" tone="brand" />
      <Button variant="primary" textCase="sentence" disabled>
        <Spinner size="sm" />
        Saving
      </Button>
      <span className="inline-flex items-center gap-2 text-sm text-slate-500">
        <Spinner size="xs" tone="muted" />
        Loading classes
      </span>
      <span className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-3 py-2 text-sm text-slate-200">
        <Spinner size="sm" tone="onDark" />
        Joining
      </span>
    </div>
    <div className="mt-4 h-40 rounded-xl border border-slate-200">
      <Spinner layout="block" text="Loading results" />
    </div>
  </Panel>
);

export const SharedPiecesDevHarness: React.FC = () => (
  <div className="h-screen [height:100dvh] overflow-y-auto bg-slate-100 pb-16">
    <AppPickersSwitch isStudentRole={false} />
    <div className="mx-auto grid max-w-5xl gap-4 p-4 lg:grid-cols-2">
      <Dropdowns />
      <Rows />
      <Popovers />
      <Spinners />
    </div>
  </div>
);
