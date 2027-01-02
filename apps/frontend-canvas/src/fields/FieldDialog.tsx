import { useEffect, useRef, useState } from 'react';
import { keepFocusInside } from '../focus-trap';
import { useI18n } from '../i18n';
import { checkName, MAX_NAME_LENGTH } from './field-name';

interface Props {
  /** The name the field has, `null` without one. */
  name: string | null;
  /** Whether another element on the board has this name. */
  taken: (name: string) => boolean;
  /** Writes the name; answers why nothing was written, or `null` when it is done. */
  onSave: (name: string) => string | null;
  /** Takes the name away; answers like `onSave`. */
  onRemove: () => string | null;
  onCancel: () => void;
}

/** "Field name…" (#1379): draws and calls back; what a name is and who may write it is decided elsewhere. */
export function FieldDialog({ name, taken, onSave, onRemove, onCancel }: Props) {
  const { t } = useI18n();
  const [value, setValue] = useState(name ?? '');
  const [problem, setProblem] = useState<'empty' | 'long' | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const save = () => {
    const checked = checkName(value);
    if ('problem' in checked) {
      setProblem(checked.problem);
      inputRef.current?.focus();
      return;
    }
    setRefusal(onSave(checked.name));
  };
  const keys = useRef({ save, onCancel });
  keys.current = { save, onCancel };

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // On the document, in the capture phase, and no further: no key pressed in the dialog, or with the focus on the page
  // behind it, does anything on the board.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        keys.current.onCancel();
      } else if (event.key === 'Enter' && event.target === inputRef.current) {
        event.preventDefault();
        keys.current.save();
      } else if (dialogRef.current) {
        keepFocusInside(event, dialogRef.current);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const error =
    problem === 'empty'
      ? t.fieldNameEmpty
      : problem === 'long'
        ? t.fieldNameLong(MAX_NAME_LENGTH)
        : null;
  const checked = checkName(value);
  const double = 'name' in checked && taken(checked.name);
  const described =
    [error && 'elysion-field-error', double && 'elysion-field-double'].filter(Boolean).join(' ') ||
    undefined;

  return (
    <div className="elysion-field-backdrop" role="presentation">
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="elysion-field-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="elysion-field-title"
      >
        <h2 id="elysion-field-title">{t.fieldNameTitle}</h2>
        <label htmlFor="elysion-field-input">{t.fieldNameLabel}</label>
        <input
          ref={inputRef}
          id="elysion-field-input"
          type="text"
          autoComplete="off"
          value={value}
          aria-invalid={error !== null}
          aria-describedby={described}
          onChange={(event) => {
            setValue(event.target.value);
            setProblem(null);
          }}
        />
        {error && (
          <p id="elysion-field-error" className="elysion-field-error" role="alert">
            {error}
          </p>
        )}
        {double && (
          <p id="elysion-field-double" role="status">
            {t.fieldNameTaken}
          </p>
        )}
        {refusal && (
          <p className="elysion-field-error" role="alert">
            {refusal}
          </p>
        )}
        <div className="elysion-field-buttons">
          <button type="button" className="elysion-comment-button" onClick={onCancel}>
            {t.fieldCancel}
          </button>
          {name !== null && (
            <button
              type="button"
              className="elysion-comment-button"
              onClick={() => setRefusal(onRemove())}
            >
              {t.fieldRemove}
            </button>
          )}
          <button type="button" className="elysion-comment-button primary" onClick={save}>
            {t.fieldSave}
          </button>
        </div>
      </div>
    </div>
  );
}
