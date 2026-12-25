import { describe, it, expect } from 'vitest';
import {
  expectShrinkingBaseline,
  parse,
  sourceFiles,
} from './helpers/uiShapeGuard';
import { findNestedDialogs } from './helpers/dialogNesting';

const MODAL = `export const Modal = ({ children }) => <div>{children}</div>;`;

const run = (files: Record<string, string>) =>
  findNestedDialogs(
    Object.entries({ 'components/common/Modal.tsx': MODAL, ...files }).map(
      ([path, text]) => parse(path, text)
    )
  );

const IMPORT = `import { Modal } from '@/components/common/Modal';`;

describe('nested dialog guard', () => {
  it('opens no working dialog over another', () => {
    const current = findNestedDialogs(
      sourceFiles(['components'], ['components/dev'], /\.tsx?$/).map((p) =>
        parse(p)
      )
    );
    expectShrinkingBaseline(
      'tests/fixtures/nestedDialogBaseline.json',
      'NESTED_DIALOG_WRITE_BASELINE',
      current,
      'A dialog opens over another dialog. Make it a step in the same dialog, or ask a short yes or no with useDialog().showConfirm. Add "allow-nested-dialog: reason" on the line for a real exception.'
    );
  }, 60_000);

  it('catches a dialog beside the shell of a dialog', () => {
    expect(
      run({
        'components/A.tsx': `${IMPORT}
          const Picker = () => <Modal>pick</Modal>;
          export const Editor = () => (<><Modal>edit</Modal>{open && <Picker />}</>);`,
      })
    ).toEqual({ 'components/A.tsx <Picker>': 1 });
  });

  it('catches a dialog opened by a child of a dialog', () => {
    expect(
      run({
        'components/Picker.tsx': `${IMPORT}
          export default () => null;
          export const Picker = () => <Modal>pick</Modal>;`,
        'components/Field.tsx': `import { Picker } from './Picker';
          export const Field = () => <div>{open && <Picker />}</div>;`,
        'components/Editor.tsx': `${IMPORT}
          import { Field } from './Field';
          export const Editor = () => <Modal><Field /></Modal>;`,
      })
    ).toEqual({ 'components/Field.tsx <Picker>': 1 });
  });

  it('counts a picker that opens over a dialog, not an inline field', () => {
    expect(
      run({
        'components/common/imagePicker/ImagePicker.tsx': `export const ImagePicker = () => <div />;`,
        'components/A.tsx': `${IMPORT}
          import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
          export const Editor = () => (<Modal><ImagePicker layout="button" /><ImagePicker /></Modal>);
          export const Page = () => <section className="p-4"><ImagePicker layout="button" /></section>;`,
      })
    ).toEqual({ 'components/A.tsx <ImagePicker>': 1 });
  });

  it('reads a component that imports on demand', () => {
    expect(
      run({
        'components/A.tsx': `${IMPORT}
          const Picker = () => <Modal>pick</Modal>;
          export const Editor = () => {
            const save = () => import('./save');
            return <Modal onClose={save}><Picker /></Modal>;
          };`,
      })
    ).toEqual({ 'components/A.tsx <Picker>': 1 });
  });

  it('allows a dialog opened from a page', () => {
    expect(
      run({
        'components/A.tsx': `${IMPORT}
          const Picker = () => <Modal>pick</Modal>;
          export const Page = () => <div><Picker /></div>;
          export const Step = () => (step ? <Picker /> : <Modal>edit</Modal>);`,
      })
    ).toEqual({});
  });
});
