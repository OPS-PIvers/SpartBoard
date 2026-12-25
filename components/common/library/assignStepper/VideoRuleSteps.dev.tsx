/* eslint-disable react-refresh/only-export-components -- the harness reads a default { title, render } export */
import React, { useState } from 'react';
import { DEFAULT_VA_BEHAVIOR } from '@/utils/videoActivityBehavior';
import { videoRuleStepDefs } from './videoRuleStepDefs';
import { videoRulesFromBehavior } from './VideoRuleStepValues';
import { Frame } from '@/components/common/library/assignStepper/RuleStepsFrame.dev';

const Preview: React.FC<{ answerRows?: boolean }> = ({ answerRows }) => {
  const [value, setValue] = useState(() =>
    videoRulesFromBehavior(structuredClone(DEFAULT_VA_BEHAVIOR))
  );
  const [open, setOpen] = useState(3);
  const defs = videoRuleStepDefs({ value, onChange: setValue, answerRows });
  return (
    <div className="mx-auto max-w-xl space-y-1.5">
      {defs.map((def, i) => (
        <Frame
          key={def.id}
          n={i + 3}
          open={open === i + 3}
          onOpen={() => setOpen(i + 3)}
          title={def.title}
          value={def.value}
        >
          {def.body}
        </Frame>
      ))}
    </div>
  );
};

export default {
  title: 'Video Activity rule steps',
  render: () => (
    <div className="space-y-8">
      <Preview />
      <p className="mx-auto max-w-xl text-xs text-slate-500">
        After the player honors shuffle and answer feedback:
      </p>
      <Preview answerRows />
    </div>
  ),
};
