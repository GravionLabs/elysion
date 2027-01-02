import { useEffect, useRef, useState } from 'react';
import { keepFocusInside } from '../focus-trap';
import { useI18n } from '../i18n';
import {
  checkNumber,
  type FieldMeaning,
  hasPart,
  MAX_NUMBER,
  MEANING_KINDS,
  MEANING_PARTS,
  type MeaningKind,
  type MeaningPart,
} from './field-meaning';
import { checkName, MAX_NAME_LENGTH } from './field-name';

export interface FieldEntry {
  name: string | null;
  meaning: FieldMeaning | null;
}

interface Props {
  /** The name the field has, `null` without one. */
  name: string | null;
  /** Whether another element on the board has this name. */
  taken: (name: string) => boolean;
  /** The meaning the field has, `null` without one. */
  meaning: FieldMeaning | null;
  /** Whether another element on the board has this meaning, part and number. */
  meaningTaken: (meaning: FieldMeaning) => boolean;
  /** The number to propose for a part, `null` when none is free. */
  proposedNumber: (kind: MeaningKind, part: MeaningPart) => number | null;
  /** Writes name and meaning; answers why nothing was written, or `null` when it is done. */
  onSave: (entry: FieldEntry) => string | null;
  /** Takes both away; answers like `onSave`. */
  onRemove: () => string | null;
  onCancel: () => void;
}

/** "Field name…" (#1379, #1381): draws and calls back; what name and meaning are and who may write them is decided elsewhere. */
export function FieldDialog({
  name,
  taken,
  meaning,
  meaningTaken,
  proposedNumber,
  onSave,
  onRemove,
  onCancel,
}: Props) {
  const { t } = useI18n();
  const [value, setValue] = useState(name ?? '');
  const [problem, setProblem] = useState<'empty' | 'long' | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [kind, setKind] = useState<MeaningKind | ''>(meaning?.kind ?? '');
  const [part, setPart] = useState<MeaningPart>(meaning?.part ?? 'what');
  // What was typed as the number; until then the field shows the stored one of this part, or the proposed one.
  const [typed, setTyped] = useState<string | null>(null);
  const [badNumber, setBadNumber] = useState(false);
  const numberRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const stored = meaning && meaning.kind === kind && meaning.part === part ? meaning : null;
  const numberValue = kind
    ? (typed ?? String(stored?.number ?? proposedNumber(kind, part) ?? ''))
    : '';
  const number = checkNumber(numberValue);
  const chosen: FieldMeaning | null = kind && number !== null ? { kind, part, number } : null;

  const save = () => {
    const checked = checkName(value);
    // A field needs a name or a meaning; "Remove" is the way to neither.
    if ('problem' in checked && (checked.problem === 'long' || !kind)) {
      setProblem(checked.problem);
      inputRef.current?.focus();
      return;
    }
    if (kind && !chosen) {
      setBadNumber(true);
      numberRef.current?.focus();
      return;
    }
    setRefusal(onSave({ name: 'name' in checked ? checked.name : null, meaning: chosen }));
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
      } else if (
        event.key === 'Enter' &&
        (event.target === inputRef.current || event.target === numberRef.current)
      ) {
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
  const doubleMeaning = chosen !== null && meaningTaken(chosen);
  const describedBy = (...ids: (string | false | null)[]) =>
    ids.filter(Boolean).join(' ') || undefined;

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
          aria-describedby={describedBy(
            error && 'elysion-field-error',
            double && 'elysion-field-double',
          )}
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
        <label htmlFor="elysion-field-meaning">{t.fieldMeaningLabel}</label>
        <select
          id="elysion-field-meaning"
          value={kind}
          onChange={(event) => {
            const next = MEANING_KINDS.find((candidate) => candidate === event.target.value) ?? '';
            setKind(next);
            if (next && !hasPart(next, part)) setPart('what');
            setProblem(null);
            setBadNumber(false);
          }}
        >
          <option value="">{t.fieldMeaningNone}</option>
          {MEANING_KINDS.map((option) => (
            <option key={option} value={option}>
              {t.fieldMeaningWords.kinds[option]}
            </option>
          ))}
        </select>
        {kind && (
          <>
            <label htmlFor="elysion-field-part">{t.fieldPartLabel}</label>
            <select
              id="elysion-field-part"
              value={part}
              onChange={(event) => {
                if (hasPart(kind, event.target.value)) setPart(event.target.value);
                setBadNumber(false);
              }}
            >
              {MEANING_PARTS[kind].map((option) => (
                <option key={option} value={option}>
                  {t.fieldMeaningWords.parts[option]}
                </option>
              ))}
            </select>
            <label htmlFor="elysion-field-number">{t.fieldNumberLabel}</label>
            <input
              ref={numberRef}
              id="elysion-field-number"
              type="number"
              min={1}
              max={MAX_NUMBER}
              step={1}
              value={numberValue}
              aria-invalid={badNumber}
              aria-describedby={describedBy(
                badNumber && 'elysion-field-number-error',
                doubleMeaning && 'elysion-field-meaning-double',
              )}
              onChange={(event) => {
                setTyped(event.target.value);
                setBadNumber(false);
              }}
            />
            {badNumber && (
              <p id="elysion-field-number-error" className="elysion-field-error" role="alert">
                {t.fieldNumberInvalid(MAX_NUMBER)}
              </p>
            )}
            {doubleMeaning && (
              <p id="elysion-field-meaning-double" role="status">
                {t.fieldMeaningTaken}
              </p>
            )}
          </>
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
          {(name !== null || meaning !== null) && (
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
