import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { stampName, useI18n } from '../i18n';
import { STAMPS, type Stamp } from '../stamp';

/** How many stamps a row of the menu has; the same as in styles/stamps.css. */
const COLUMNS = 4;

export interface StampButtonProps {
  /** The current stamp, which the button shows. */
  stamp: Stamp;
  stamping: boolean;
  /** Starts stamping with a stamp; `null` ends it. */
  onStamp: (stamp: Stamp | null) => void;
  /** Why the board cannot be changed right now; the button then says so and does nothing. */
  lockedReason?: string;
}

/** Where a key moves the focus in the menu, from the stamp at `index`; `null` for a key that does not move it. */
function nextIndex(key: string, index: number): number | null {
  const steps: Record<string, number> = {
    ArrowRight: 1,
    ArrowLeft: -1,
    ArrowDown: COLUMNS,
    ArrowUp: -COLUMNS,
  };
  if (key === 'Home') return 0;
  if (key === 'End') return STAMPS.length - 1;
  return key in steps ? (index + steps[key] + STAMPS.length) % STAMPS.length : null;
}

/** The split button of the stamps: the main part starts and ends stamping, the arrow opens the menu of the stamps. */
export function StampButton({ stamp, stamping, onStamp, lockedReason }: StampButtonProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const arrowRef = useRef<HTMLButtonElement>(null);
  const locked = lockedReason !== undefined;
  const menuShown = open && !locked;
  const titled = (title: string) => (locked ? `${title}: ${lockedReason}` : title);

  useEffect(() => {
    if (locked) setOpen(false); // it does not come back by itself when the lock ends
  }, [locked]);

  useEffect(() => {
    if (!menuShown) return;
    rootRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [menuShown]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      arrowRef.current?.focus();
      return;
    }
    if (event.key === 'Tab') {
      setOpen(false);
      return;
    }
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
    const next = nextIndex(event.key, items.indexOf(document.activeElement as HTMLElement));
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    items[next].focus();
  };

  return (
    <div className="elysion-stamps" ref={rootRef}>
      <button
        type="button"
        className={
          stamping
            ? 'elysion-icon-button elysion-stamps__main active'
            : 'elysion-icon-button elysion-stamps__main'
        }
        aria-label={t.stamp}
        aria-pressed={stamping}
        aria-disabled={locked || undefined}
        title={titled(`${t.stamp} (${stampName(t, stamp.name)})`)}
        data-testid="elysion-tool-stamp"
        onClick={locked ? undefined : () => onStamp(stamping ? null : stamp)}
      >
        <span aria-hidden="true">{stamp.emoji}</span>
      </button>
      <button
        ref={arrowRef}
        type="button"
        className={
          menuShown
            ? 'elysion-icon-button elysion-stamps__arrow active'
            : 'elysion-icon-button elysion-stamps__arrow'
        }
        aria-label={t.stampChoose}
        aria-haspopup="menu"
        aria-expanded={menuShown}
        aria-disabled={locked || undefined}
        title={titled(t.stampChoose)}
        data-testid="elysion-stamp-choose"
        onClick={locked ? undefined : () => setOpen(!open)}
      >
        <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden="true" focusable="false">
          <path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      </button>
      {menuShown && (
        <div
          className="elysion-stamps__menu"
          role="menu"
          aria-label={t.stampChoose}
          onKeyDown={onKeyDown}
        >
          {STAMPS.map((choice) => (
            <button
              key={choice.name}
              type="button"
              role="menuitemradio"
              aria-checked={choice.name === stamp.name}
              className="elysion-stamps__choice"
              aria-label={stampName(t, choice.name)}
              title={stampName(t, choice.name)}
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                onStamp(choice);
              }}
            >
              <span aria-hidden="true">{choice.emoji}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
