import React, { useMemo, useState } from 'react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { Select } from '@/components/common/Select';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { useAuth } from '@/context/useAuth';
import { useToolLabel } from '@/hooks/useToolLabel';
import { TOOLS } from '@/config/tools';
import { tourAttr } from '@/config/tourAnchors';
import type { InternalToolType, LinkTarget, WidgetType } from '@/types';
import { hasLinkableLibrary, normalizeUrl } from './linkTargets';
import {
  readLinkableItems,
  useLinkableItems,
  type LinkableItemsSource,
} from './useLinkableItems';

const INTERNAL_TOOLS: readonly string[] = [
  'record',
  'magic',
  'remote',
] satisfies InternalToolType[];

export interface LinkDialogResult {
  text: string;
  target: LinkTarget;
}

export interface LinkDialogProps {
  isOpen: boolean;
  /** The linked words; the teacher can change them. */
  initialText: string;
  /** The link being edited; absent for a new link. */
  initialTarget?: LinkTarget;
  onSave: (result: LinkDialogResult) => void;
  /** Shown for an existing link. */
  onRemove?: () => void;
  onClose: () => void;
  /** Harness hosts list fixture items. */
  itemsSource?: LinkableItemsSource;
}

type Mode = 'url' | 'widget';

/** The one Add link dialog for To-Dos tasks and Text notes: a web address, a widget, or a library item. */
export const LinkDialog: React.FC<LinkDialogProps> = (props) =>
  props.isOpen ? <LinkDialogBody {...props} /> : null;

const LinkDialogBody: React.FC<LinkDialogProps> = ({
  initialText,
  initialTarget,
  onSave,
  onRemove,
  onClose,
  itemsSource = readLinkableItems,
}) => {
  const { user, canAccessWidget } = useAuth();
  const toolLabel = useToolLabel();
  const [text, setText] = useState(initialText);
  const [mode, setMode] = useState<Mode>(initialTarget?.kind ?? 'url');
  const [url, setUrl] = useState(
    initialTarget?.kind === 'url' ? initialTarget.url : ''
  );
  const [widgetType, setWidgetType] = useState<WidgetType | ''>(
    initialTarget?.kind === 'widget' ? initialTarget.widgetType : ''
  );
  const [itemId, setItemId] = useState(
    initialTarget?.kind === 'widget' ? (initialTarget.itemId ?? '') : ''
  );
  const [showErrors, setShowErrors] = useState(false);

  const widgetOptions = useMemo(
    () =>
      TOOLS.filter(
        (t): t is typeof t & { type: WidgetType } =>
          !INTERNAL_TOOLS.includes(t.type) &&
          canAccessWidget(t.type as WidgetType)
      )
        .map((t) => ({ value: t.type, label: toolLabel(t.type) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [canAccessWidget, toolLabel]
  );

  const libraryType =
    mode === 'widget' && widgetType && hasLinkableLibrary(widgetType)
      ? widgetType
      : null;
  const { items, loading, failed } = useLinkableItems(
    user?.uid,
    libraryType,
    itemsSource
  );
  // A linked item that left the library still shows by its saved title.
  const savedItem =
    initialTarget?.kind === 'widget' &&
    initialTarget.widgetType === widgetType &&
    initialTarget.itemId &&
    !items.some((i) => i.id === initialTarget.itemId)
      ? {
          id: initialTarget.itemId,
          title: initialTarget.itemTitle ?? 'Untitled',
        }
      : null;
  const itemOptions = [
    { value: '', label: 'Widget only' },
    ...(savedItem ? [savedItem] : []).concat(items).map((i) => ({
      value: i.id,
      label: i.title,
    })),
  ];

  const trimmedText = text.trim();
  const normalizedUrl = normalizeUrl(url);
  const textError = trimmedText ? undefined : 'Enter the text to show.';
  const urlError =
    mode === 'url' && !normalizedUrl ? 'Enter a full web address.' : undefined;
  const widgetError =
    mode === 'widget' && !widgetType ? 'Select a widget.' : undefined;

  const save = () => {
    if (textError || urlError || widgetError) {
      setShowErrors(true);
      return;
    }
    if (mode === 'url' && normalizedUrl) {
      onSave({
        text: trimmedText,
        target: { kind: 'url', url: normalizedUrl },
      });
      return;
    }
    if (!widgetType) return;
    const item =
      items.find((i) => i.id === itemId) ??
      (savedItem?.id === itemId ? savedItem : null);
    onSave({
      text: trimmedText,
      target: {
        kind: 'widget',
        widgetType,
        ...(item ? { itemId: item.id, itemTitle: item.title } : {}),
      },
    });
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={initialTarget ? 'Edit link' : 'Add link'}
      maxWidth="max-w-md"
      footer={
        <div className="flex flex-wrap items-center justify-center gap-2">
          {onRemove && (
            <Button
              type="button"
              variant="ghost-danger"
              textCase="sentence"
              {...tourAttr('link-dialog.remove')}
              onClick={onRemove}
            >
              Remove link
            </Button>
          )}
          <Button
            type="button"
            variant="quiet"
            textCase="sentence"
            {...tourAttr('link-dialog.cancel')}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            textCase="sentence"
            {...tourAttr('link-dialog.save')}
            onClick={save}
          >
            Save
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <TextField
          label="Text"
          value={text}
          onChange={setText}
          maxLength={200}
          error={showErrors ? textError : undefined}
          anchor={tourAttr('link-dialog.text')}
          autoFocus={!initialText}
        />
        <SegmentedControl<Mode>
          value={mode}
          onChange={(next) => {
            setMode(next);
            setShowErrors(false);
          }}
          ariaLabel="Link to"
          role="radiogroup"
          fullWidth
          options={[
            {
              value: 'url',
              label: 'Web address',
              anchor: tourAttr('link-dialog.mode-url'),
            },
            {
              value: 'widget',
              label: 'Widget',
              anchor: tourAttr('link-dialog.mode-widget'),
            },
          ]}
        />
        {mode === 'url' ? (
          <TextField
            label="Web address"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            onChange={setUrl}
            error={showErrors ? urlError : undefined}
            anchor={tourAttr('link-dialog.url')}
            autoFocus={!!initialText}
          />
        ) : (
          <>
            <Select<WidgetType | ''>
              label="Widget"
              value={widgetType}
              onChange={(next) => {
                setWidgetType(next);
                setItemId('');
              }}
              placeholder="Select a widget"
              options={widgetOptions}
              error={showErrors ? widgetError : undefined}
              anchor={tourAttr('link-dialog.widget')}
            />
            {libraryType && (
              <Select
                label="Item"
                value={itemId}
                onChange={setItemId}
                options={itemOptions}
                disabled={loading}
                hint={
                  loading
                    ? 'Loading your library.'
                    : failed
                      ? "Couldn't load your library. Try again."
                      : undefined
                }
                anchor={tourAttr('link-dialog.item')}
              />
            )}
          </>
        )}
        {/* no-tour-anchor: hidden submit for Enter, never visible */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
};
