import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { Button } from '@/components/common/Button';
import { TextAreaField, TextField } from '@/components/common/TextField';
import { useAuth } from '@/context/useAuth';
import { getLocalIsoDate } from '@/utils/localDate';
import { ANALYTICS_NUMBER } from './analyticsTheme';
import {
  MESSAGE_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  defaultShowUntil,
  sendGroupMessage,
} from './groupMessage';

const focusOnMount = (el: HTMLElement | null) => el?.focus();

export const GroupMessageForm: React.FC<{
  emails: string[];
  onBack: () => void;
}> = ({ emails, onBack }) => {
  const { user, orgId } = useAuth();
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [showUntil, setShowUntil] = useState(() => defaultShowUntil());
  const [status, setStatus] = useState<'draft' | 'sending' | 'sent' | 'failed'>(
    'draft'
  );
  const today = getLocalIsoDate();
  const people = `${ANALYTICS_NUMBER.format(emails.length)} staff`;
  const ready =
    title.trim() !== '' && message.trim() !== '' && showUntil >= today;

  if (status === 'sent') {
    return (
      <div className="flex flex-col items-center gap-3 py-10 text-center motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 motion-safe:duration-300">
        <CheckCircle2 className="h-10 w-10 text-emerald-600" aria-hidden />
        <p role="status" className="text-base font-semibold text-slate-800">
          Message sent to {people}
        </p>
        <p className="text-sm text-slate-600">
          You can edit or stop it in Announcements.
        </p>
        <Button
          {...tourAttr('admin.analytics.message-back')}
          ref={focusOnMount}
          variant="secondary"
          size="sm"
          textCase="sentence"
          onClick={onBack}
        >
          Back to list
        </Button>
      </div>
    );
  }

  const send = async () => {
    setStatus('sending');
    try {
      await sendGroupMessage(
        { title, message, showUntil, emails },
        { email: user?.email ?? 'admin', orgId: orgId ?? null }
      );
      setStatus('sent');
    } catch (err) {
      console.error('[GroupMessageForm] Send failed:', err);
      setStatus('failed');
    }
  };

  return (
    <form
      className="space-y-4 pb-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-right-4 motion-safe:duration-200"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && status !== 'sending') void send();
      }}
    >
      <p className="text-sm text-slate-600">
        This message appears on their board the next time they open Spartboard.
      </p>
      <TextField
        label="Title"
        inputRef={focusOnMount}
        anchor={tourAttr('admin.analytics.message-title')}
        value={title}
        onChange={setTitle}
        maxLength={TITLE_MAX_LENGTH}
      />
      <TextAreaField
        label="Message"
        anchor={tourAttr('admin.analytics.message-text')}
        value={message}
        onChange={setMessage}
        maxLength={MESSAGE_MAX_LENGTH}
        rows={5}
      />
      <TextField
        label="Show until"
        type="date"
        anchor={tourAttr('admin.analytics.message-until')}
        value={showUntil}
        onChange={setShowUntil}
        min={today}
        className="sm:w-56"
      />
      {status === 'failed' && (
        <p role="alert" className="text-sm text-brand-red">
          Couldn&apos;t send this message. Try again.
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          {...tourAttr('admin.analytics.message-back')}
          type="button"
          variant="secondary"
          textCase="sentence"
          disabled={status === 'sending'}
          onClick={onBack}
        >
          Cancel
        </Button>
        <Button
          {...tourAttr('admin.analytics.message-send')}
          type="submit"
          variant="primary"
          textCase="sentence"
          disabled={!ready || status === 'sending'}
        >
          {status === 'sending' ? 'Sending' : `Send to ${people}`}
        </Button>
      </div>
    </form>
  );
};
