/**
 * The header of the demo page: what a host of `<elysion-canvas>` offers around the canvas (timer, voting, export,
 * import, samples, theme, language, reset). It drives the canvas by its public methods and follows its events.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ExportFormat } from '../board-io';
import { remaining, type TimerState } from '../facilitation/timer';
import type { VotingView } from '../facilitation/voting';
import type { Locale } from '../i18n';
import type { CanvasTheme } from '../useResolvedTheme';
import type { DemoCanvas } from './canvas';
import { type Sample, sampleAddress, SAMPLES } from './samples';
import { STRINGS } from './strings';

export const DOCS_URL = 'https://gravionlabs.github.io/elysion/';
export const REPOSITORY_URL = 'https://github.com/GravionLabs/elysion';

const FORMATS: ReadonlyArray<{ format: ExportFormat; label: string }> = [
  { format: 'png', label: 'PNG' },
  { format: 'svg', label: 'SVG' },
  { format: 'pdf', label: 'PDF' },
  { format: 'excalidraw', label: '.excalidraw' },
];

type Panel = 'timer' | 'voting' | 'export' | 'samples';

export interface DemoHeaderProps {
  canvas: DemoCanvas;
  locale: Locale;
  theme: CanvasTheme;
  onLocale: (locale: Locale) => void;
  onTheme: (theme: CanvasTheme) => void;
  onReset: () => void;
}

export function formatTime(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Not at once: the browser may not have started to read it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const detailOf = (event: Event): unknown => (event as CustomEvent).detail;

export function DemoHeader({ canvas, locale, theme, onLocale, onTheme, onReset }: DemoHeaderProps) {
  const t = STRINGS[locale];
  const [panel, setPanel] = useState<Panel | null>(null);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [voting, setVoting] = useState<VotingView | null>(null);
  const [others, setOthers] = useState(0);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(Date.now);
  const [minutes, setMinutes] = useState(5);
  const [votes, setVotes] = useState(3);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const replaceDialog = useRef<HTMLDialogElement>(null);
  /** The sample that waits for the answer to the question before it replaces the board. */
  const chosen = useRef('');
  const themeRef = useRef(onTheme);
  themeRef.current = onTheme;

  // Before the canvas is attached, so that no event is missed.
  useLayoutEffect(() => {
    const listeners: Record<string, (event: Event) => void> = {
      timer: (event) => {
        setNow(Date.now());
        setTimer((detailOf(event) as { state: TimerState | null }).state);
      },
      voting: (event) => setVoting((detailOf(event) as { session: VotingView | null }).session),
      presence: (event) => setOthers((detailOf(event) as { users: unknown[] }).users.length),
      // The canvas has a switch of its own in its menu.
      themechange: (event) => themeRef.current((detailOf(event) as { theme: CanvasTheme }).theme),
      notice: (event) => setMessage((detailOf(event) as { message: string }).message),
      error: (event) => setMessage((detailOf(event) as { message: string })?.message ?? ''),
      fileerror: (event) => setMessage((detailOf(event) as { message: string }).message),
    };
    for (const [name, listener] of Object.entries(listeners))
      canvas.addEventListener(name, listener);
    return () => {
      for (const [name, listener] of Object.entries(listeners))
        canvas.removeEventListener(name, listener);
    };
  }, [canvas]);

  // Escape closes the open panel, wherever the focus is.
  useEffect(() => {
    if (!panel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setPanel(null);
      document.getElementById(`demo-open-${panel}`)?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [panel]);

  // An action can replace the button that had the focus (start by pause, end by start): it stays in the panel.
  const hasTimer = timer !== null;
  const timerRuns = timer !== null && timer.pausedAt === null;
  useEffect(() => {
    if (panel && document.activeElement === document.body)
      document.getElementById(`demo-panel-${panel}`)?.focus();
  }, [panel, hasTimer, timerRuns, voting?.status]);

  const running = timer !== null && timer.pausedAt === null;
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, [running]);
  const left = timer ? remaining(timer, now) : 0;

  /** An action of the canvas; what it refuses is said in the header. */
  const run = (action: () => Promise<unknown>) => {
    setMessage('');
    void action().catch((error: unknown) =>
      setMessage(error instanceof Error ? error.message : String(error)),
    );
  };

  const toggle = (name: Panel) => setPanel((open) => (open === name ? null : name));
  const disclosure = (name: Panel, label: string, content: ReactNode) => (
    <div className="demo-disclosure">
      <button
        type="button"
        id={`demo-open-${name}`}
        className="demo-button"
        aria-expanded={panel === name}
        aria-controls={`demo-panel-${name}`}
        onClick={() => toggle(name)}
      >
        {label}
      </button>
      {panel === name && (
        <div
          className="demo-panel"
          id={`demo-panel-${name}`}
          role="group"
          aria-label={t[name]}
          tabIndex={-1}
        >
          {content}
        </div>
      )}
    </div>
  );

  const button = (label: string, onClick: () => void, extra = '') => (
    <button type="button" className={`demo-button ${extra}`} onClick={onClick}>
      {label}
    </button>
  );

  const timerPanel = timer ? (
    <>
      <p role="timer" className="demo-time">
        {left === 0 && running ? t.timeUp : formatTime(left)}
      </p>
      {running
        ? button(t.pause, () => run(() => canvas.pauseTimer()))
        : button(t.resume, () => run(() => canvas.resumeTimer()))}
      {button(t.addMinute, () => run(() => canvas.extendTimer(60_000)))}
      {button(t.stop, () => run(() => canvas.stopTimer()))}
    </>
  ) : (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        run(() => canvas.startTimer(minutes * 60_000));
      }}
    >
      <label>
        {t.minutes}
        <input
          type="number"
          min={1}
          max={1440}
          required
          value={minutes}
          onChange={(event) => setMinutes(event.target.valueAsNumber || 0)}
        />
      </label>
      <button type="submit" className="demo-button demo-primary">
        {t.start}
      </button>
    </form>
  );

  const votingPanel =
    voting?.status === 'open' ? (
      <>
        <p>{t.used(voting.myVotes, voting.votesPerPerson)}</p>
        <p className="demo-hint">{t.votingHint}</p>
        {button(t.endVoting, () => run(() => canvas.endVoting()), 'demo-primary')}
      </>
    ) : (
      <>
        {voting?.tally && (
          <>
            <h2>{t.results}</h2>
            {voting.tally.length === 0 ? (
              <p>{t.noVotes}</p>
            ) : (
              <ol>
                {voting.tally.map((entry) => (
                  <li key={entry.elementId}>
                    {button(`${entry.label} (${entry.count})`, () =>
                      run(() => canvas.scrollToElement(entry.elementId)),
                    )}
                  </li>
                ))}
              </ol>
            )}
            {button(t.clearResults, () => run(() => canvas.clearVotingResults()))}
          </>
        )}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            run(() => canvas.startVoting({ votesPerPerson: votes }));
          }}
        >
          <label>
            {t.votes}
            <input
              type="number"
              min={1}
              max={100}
              required
              value={votes}
              onChange={(event) => setVotes(event.target.valueAsNumber || 0)}
            />
          </label>
          <button type="submit" className="demo-button demo-primary">
            {t.startVoting}
          </button>
        </form>
        <p className="demo-hint">{t.votingHint}</p>
      </>
    );

  const exportPanel = FORMATS.map(({ format, label }) => (
    <button
      key={format}
      type="button"
      className="demo-button"
      onClick={() => {
        setPanel(null);
        run(async () => {
          const blob = await canvas.exportBoard(format);
          if (blob) download(blob, `elysion-board.${format}`);
          else setMessage(t.nothingToExport);
        });
      }}
    >
      {label}
    </button>
  ));

  const loadSample = async (address: string) => {
    // A failed request rejects or answers with an error page: neither goes to the board.
    const response = await fetch(address).catch(() => null);
    if (!response?.ok) throw new Error(t.sampleFailed);
    await canvas.importFile(await response.blob());
  };

  const chooseSample = (sample: Sample) => {
    // The panel goes: its button keeps the focus, also for when the dialog closes.
    document.getElementById('demo-open-samples')?.focus();
    setPanel(null);
    run(async () => {
      const address = sampleAddress(sample.file, locale);
      if (!address) throw new Error(t.sampleFailed);
      // An empty board has no picture.
      if (await canvas.exportThumbnail()) {
        chosen.current = address;
        replaceDialog.current?.showModal();
      } else await loadSample(address);
    });
  };

  const samplesPanel = (
    <ul className="demo-samples">
      {SAMPLES.map((sample) => (
        <li key={sample.file}>
          <button type="button" className="demo-button" onClick={() => chooseSample(sample)}>
            {sample.name[locale]}
            <span className="demo-hint">{t.sampleSize(sample.minutes, sample.areas)}</span>
          </button>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <div className="demo-bar">
        <h1>{t.title}</h1>
        <div className="demo-controls">
          {disclosure('timer', timer ? `${t.timer} ${formatTime(left)}` : t.timer, timerPanel)}
          {disclosure('voting', t.voting, votingPanel)}
          {disclosure('export', t.export, exportPanel)}
          <button
            type="button"
            className="demo-button"
            aria-label={t.importFile}
            onClick={() => fileInput.current?.click()}
          >
            {t.import}
          </button>
          <input
            ref={fileInput}
            type="file"
            accept=".excalidraw,application/json"
            hidden
            aria-label={t.importFile}
            onChange={(event) => {
              const input = event.target;
              const file = input.files?.[0];
              if (file) run(() => canvas.importFile(file));
              input.value = ''; // the same file can be chosen again
            }}
          />
          {disclosure('samples', t.samples, samplesPanel)}
          <button
            type="button"
            className="demo-button"
            aria-pressed={theme === 'dark'}
            onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {t.darkMode}
          </button>
          <select
            className="demo-button"
            aria-label={t.language}
            value={locale}
            onChange={(event) => onLocale(event.target.value === 'de' ? 'de' : 'en')}
          >
            <option value="en">English</option>
            <option value="de">Deutsch</option>
          </select>
          {button(t.reset, () => dialog.current?.showModal())}
        </div>
        <nav className="demo-links">
          <a href={DOCS_URL}>{t.docs}</a>
          <a href={REPOSITORY_URL}>{t.repository}</a>
        </nav>
      </div>
      <p className="demo-info">
        {t.info} <span role="status">{others > 0 ? t.otherTab : t.tabsHint}</span>
      </p>
      <p className="demo-message" role="alert">
        {message}
      </p>
      <dialog ref={dialog} className="demo-dialog" aria-labelledby="demo-reset-title">
        <h2 id="demo-reset-title">{t.resetQuestion}</h2>
        <p>{t.resetWarning}</p>
        <div className="demo-dialog-actions">
          {button(t.cancel, () => dialog.current?.close())}
          {button(
            t.reset,
            () => {
              dialog.current?.close();
              onReset();
            },
            'demo-danger',
          )}
        </div>
      </dialog>
      <dialog ref={replaceDialog} className="demo-dialog" aria-labelledby="demo-replace-title">
        <h2 id="demo-replace-title">{t.replaceQuestion}</h2>
        <p>{t.replaceWarning}</p>
        <div className="demo-dialog-actions">
          {button(t.cancel, () => replaceDialog.current?.close())}
          {button(
            t.replace,
            () => {
              replaceDialog.current?.close();
              run(() => loadSample(chosen.current));
            },
            'demo-danger',
          )}
        </div>
      </dialog>
    </>
  );
}
