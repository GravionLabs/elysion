/** Says on the first visit that the page is a demo of limited scope. Closed once, it stays away in this browser. */
import { useEffect, useRef } from 'react';
import type { Locale } from '../i18n';
import { DOCS_URL } from './DemoHeader';
import { STRINGS } from './strings';
import type { DemoStorage } from './voting-api';

export const NOTICE_SEEN_STORAGE_KEY = 'elysion-demo:notice-seen';

export interface DemoNoticeProps {
  locale: Locale;
  storage: DemoStorage | null;
  store: (key: string, value: string) => void;
}

export function DemoNotice({ locale, storage, store }: DemoNoticeProps) {
  const t = STRINGS[locale];
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element || element.open || storage?.getItem(NOTICE_SEEN_STORAGE_KEY)) return;
    element.showModal();
    closeButton.current?.focus(); // not the link, which comes first
  }, [storage]);

  return (
    <dialog
      ref={dialog}
      className="demo-dialog"
      aria-labelledby="demo-notice-title"
      aria-describedby="demo-notice-text"
      // The button and Escape both end here.
      onClose={() => store(NOTICE_SEEN_STORAGE_KEY, 'yes')}
    >
      <h2 id="demo-notice-title">{t.noticeTitle}</h2>
      <p id="demo-notice-text">{t.noticeText}</p>
      <p>
        <a href={DOCS_URL}>{t.docs}</a>
      </p>
      <div className="demo-dialog-actions">
        <button
          ref={closeButton}
          type="button"
          className="demo-button demo-primary"
          onClick={() => dialog.current?.close()}
        >
          {t.noticeClose}
        </button>
      </div>
    </dialog>
  );
}
