import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useI18n, type Messages } from '../i18n';
import {
  CommentError,
  MAX_COMMENT_LENGTH,
  canDeleteMessage,
  mentionsPerson,
  renderText,
  storeText,
  type CommentAnchor,
  type CommentAuthor,
  type CommentThread,
  type MentionNames,
} from './comments';
import {
  MIN_SEARCH_LENGTH,
  SEARCH_DELAY_MS,
  activeMention,
  applyMention,
  mergePeople,
  type MentionSearch,
  type Person,
} from './mentions';

export interface CommentPanelProps {
  threads: readonly CommentThread[];
  me: CommentAuthor;
  /** The board's owner deletes any message; everybody else only their own (a rule of the interface, see comments.ts). */
  moderate: boolean;
  /** The person's other id, the business backend's, which a mention picked from the host's people stores (#1120). */
  memberId?: string;
  /** Only the threads that mention the person are shown. */
  mentionsOnly: boolean;
  onMentionsOnly: (on: boolean) => void;
  /** Where a new comment is being written, or `null`. */
  pending: CommentAnchor | null;
  /** The thread a marker was clicked for: drawn out and scrolled to. */
  activeId: string | null;
  /** The people `@` offers. */
  directory: readonly Person[];
  /** The host's search for people, asked once two characters are typed after `@`; without one only the directory is offered. */
  search?: MentionSearch;
  /** The names of every id the texts mention. */
  names: ReadonlyMap<string, string>;
  /** What a thread hangs on, in words ("Sticky note: Ship it"), or `null` when the element is gone. */
  describeAnchor: (anchor: CommentAnchor) => string | null;
  /** Each throws a {@link CommentError} when the change is refused. */
  onStart: (text: string, mentionNames: MentionNames) => void;
  onReply: (threadId: string, text: string, mentionNames: MentionNames) => void;
  onResolve: (threadId: string, resolved: boolean) => void;
  onDelete: (threadId: string, messageId: string) => void;
  /** Wants to place a new comment: the tool is armed again. */
  onNew: () => void;
  onCancelNew: () => void;
  onShow: (threadId: string) => void;
  onClose: () => void;
  /** The tool is armed and waiting for a click. */
  placing: boolean;
}

function problemText(error: unknown, t: Messages): string {
  if (error instanceof CommentError) {
    if (error.reason === 'too-long') return t.commentTooLong(MAX_COMMENT_LENGTH);
    if (error.reason === 'too-many') return t.commentTooMany;
  }
  return t.commentFailed;
}

interface ComposerProps {
  placeholder: string;
  sendLabel: string;
  directory: readonly Person[];
  search?: MentionSearch;
  autoFocus?: boolean;
  onSubmit: (stored: string, mentionNames: MentionNames) => void;
  onCancel?: () => void;
}

/** A text box for one message: `@` offers the people, and what is stored has their ids instead of their names. */
function Composer({
  placeholder,
  sendLabel,
  directory,
  search,
  autoFocus,
  onSubmit,
  onCancel,
}: ComposerProps) {
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [highlight, setHighlight] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const listId = useId();

  const mention = useMemo(() => activeMention(text, caret), [text, caret]);
  // What the host's search found for the typed part; the last answer wins and an error leaves the local list as it is.
  const [found, setFound] = useState<{ query: string; people: readonly Person[] }>({
    query: '',
    people: [],
  });
  const query = mention && !dismissed ? mention.query.trim() : '';
  useEffect(() => {
    if (!search || query.length < MIN_SEARCH_LENGTH) return;
    let current = true;
    const timer = setTimeout(() => {
      Promise.resolve(search(query))
        .then((people) => {
          if (current) setFound({ query, people: people ?? [] });
        })
        .catch(() => {
          if (current) setFound({ query, people: [] });
        });
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, query]);
  const options = useMemo(
    () =>
      mention && !dismissed
        ? mergePeople(directory, found.query === query ? found.people : [], mention.query)
        : [],
    [mention, dismissed, directory, found, query],
  );
  const open = options.length > 0;

  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  const choose = (person: Person) => {
    if (!mention) return;
    const next = applyMention(text, caret, mention, person);
    setText(next.text);
    setCaret(next.caret);
    setPicked(new Map(picked).set(person.name, person.id));
    setHighlight(0);
    setDismissed(true); // "@Name " would still read as a mention in progress (names have spaces); typing opens the list again
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const left = MAX_COMMENT_LENGTH - text.length;
  const send = () => {
    if (!text.trim() || left < 0) return;
    try {
      const stored = storeText(text, picked);
      onSubmit(stored, Object.fromEntries([...picked].map(([name, id]) => [id, name])));
      setText('');
      setCaret(0);
      setPicked(new Map());
      setError(null);
    } catch (problem) {
      setError(problemText(problem, t));
    }
  };

  return (
    <div className="elysion-comment-composer">
      <textarea
        ref={field}
        rows={3}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${highlight}` : undefined}
        onChange={(event) => {
          setText(event.target.value);
          setCaret(event.target.selectionStart);
          setDismissed(false);
          setHighlight(0);
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={(event) => {
          event.stopPropagation(); // typing is not a shortcut of the canvas
          if (open) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : options.length - 1;
              setHighlight((highlight + step) % options.length);
              return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              event.preventDefault();
              choose(options[Math.min(highlight, options.length - 1)]);
              return;
            }
            if (event.key === 'Escape') {
              event.preventDefault();
              setDismissed(true);
              return;
            }
          }
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            send();
          } else if (event.key === 'Escape' && onCancel) {
            event.preventDefault();
            onCancel();
          }
        }}
      />
      {open && (
        <p className="elysion-visually-hidden" role="status">
          {t.commentMentionsFound(options.length)}
        </p>
      )}
      {open && (
        <ul
          id={listId}
          className="elysion-comment-mentions"
          role="listbox"
          aria-label={t.commentMentions}
        >
          {options.map((person, index) => (
            <li
              key={person.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === highlight}
              className={index === highlight ? 'active' : undefined}
              onMouseDown={(event) => {
                event.preventDefault(); // the text box keeps its focus
                choose(person);
              }}
            >
              {person.name}
            </li>
          ))}
        </ul>
      )}
      {(left < 200 || error) && (
        <p
          className={left < 0 || error ? 'elysion-comment-note error' : 'elysion-comment-note'}
          role="status"
        >
          {error ??
            (left < 0 ? t.commentTooLong(MAX_COMMENT_LENGTH) : t.commentCharactersLeft(left))}
        </p>
      )}
      <div className="elysion-comment-actions">
        <button
          type="button"
          className="elysion-comment-button primary"
          disabled={!text.trim() || left < 0}
          onClick={send}
        >
          {sendLabel}
        </button>
        {onCancel && (
          <button type="button" className="elysion-comment-button" onClick={onCancel}>
            {t.commentCancel}
          </button>
        )}
      </div>
    </div>
  );
}

function ThreadCard({
  thread,
  mentionsMe,
  props,
}: {
  thread: CommentThread;
  mentionsMe: boolean;
  props: CommentPanelProps;
}) {
  const { t, locale } = useI18n();
  const { me, moderate, names, activeId } = props;
  const card = useRef<HTMLLIElement>(null);
  const active = activeId === thread.id;
  const where = props.describeAnchor(thread.anchor);
  const format = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }),
    [locale],
  );

  const hidden = props.mentionsOnly && !mentionsMe;
  // A hidden card cannot be scrolled to: the filter may turn off only after the card became active.
  useEffect(() => {
    if (active && !hidden) card.current?.scrollIntoView?.({ block: 'nearest' });
  }, [active, hidden]);

  return (
    <li
      ref={card}
      className={[
        'elysion-comment-thread',
        thread.resolved ? 'resolved' : '',
        active ? 'active' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      data-comment-thread={thread.id}
      // Hidden, not removed: a reply that is being written stays.
      hidden={hidden}
    >
      {mentionsMe && (
        <span
          className="elysion-comment-mark"
          role="img"
          aria-label={t.commentMentionsYou}
          title={t.commentMentionsYou}
        >
          @
        </span>
      )}
      <button
        type="button"
        className="elysion-comment-where"
        title={t.commentShow}
        onClick={() => props.onShow(thread.id)}
      >
        {where ?? ('elementId' in thread.anchor ? t.commentElementGone : t.commentOnPoint)}
      </button>
      <ul className="elysion-comment-messages">
        {thread.messages.map((message) => (
          <li key={message.id} data-comment-message={message.id}>
            <div className="elysion-comment-meta">
              <strong>{message.authorName}</strong>
              <time dateTime={new Date(message.createdAt).toISOString()}>
                {format.format(message.createdAt)}
              </time>
              {canDeleteMessage(message, me.id, moderate) && (
                <button
                  type="button"
                  className="elysion-comment-link"
                  aria-label={t.commentDeleteLabel(message.authorName)}
                  onClick={() => props.onDelete(thread.id, message.id)}
                >
                  {t.commentDelete}
                </button>
              )}
            </div>
            <p className="elysion-comment-text">{renderText(message.text, names)}</p>
          </li>
        ))}
      </ul>
      {thread.resolved && thread.resolvedBy && (
        <p className="elysion-comment-note">{t.commentResolvedBy(thread.resolvedBy.name)}</p>
      )}
      {!thread.resolved && (
        <Composer
          placeholder={t.replyPlaceholder}
          sendLabel={t.replySend}
          directory={props.directory}
          search={props.search}
          onSubmit={(text, mentioned) => props.onReply(thread.id, text, mentioned)}
        />
      )}
      <div className="elysion-comment-actions">
        <button
          type="button"
          className="elysion-comment-button"
          onClick={() => props.onResolve(thread.id, !thread.resolved)}
        >
          {thread.resolved ? t.commentReopen : t.commentResolve}
        </button>
      </div>
    </li>
  );
}

/**
 * The side panel of the comments (#733): the threads, unresolved first, each with its messages, a reply box, Resolve or Reopen
 * and Delete; and the box for a new comment once a place was clicked. Viewers have all of it: their writes to the comments are
 * the one thing the realtime service lets through.
 */
export function CommentPanel(props: CommentPanelProps) {
  const { t } = useI18n();
  const { threads, pending } = props;
  const open = threads.filter((thread) => !thread.resolved);
  const resolved = threads.filter((thread) => thread.resolved);
  const myIds = props.memberId ? [props.me.id, props.memberId] : [props.me.id];
  const mine = new Set(
    threads.filter((thread) => mentionsPerson(thread, myIds)).map((thread) => thread.id),
  );
  const shown = (list: readonly CommentThread[]) =>
    props.mentionsOnly ? list.filter((thread) => mine.has(thread.id)) : list;
  const sections = [
    { key: 'open', list: open, heading: t.commentsOpenHeading(shown(open).length) },
    { key: 'resolved', list: resolved, heading: t.commentsResolvedHeading(shown(resolved).length) },
  ];
  const headingId = useId();

  return (
    <aside
      className="elysion-comments"
      aria-labelledby={headingId}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) props.onClose();
      }}
    >
      <header className="elysion-comments__header">
        <h2 id={headingId}>{t.commentsPanel}</h2>
        {!pending && (
          <button
            type="button"
            className="elysion-comment-button"
            aria-pressed={props.placing}
            onClick={props.onNew}
          >
            {t.commentsNew}
          </button>
        )}
        <button
          type="button"
          className="elysion-comment-close"
          aria-label={t.commentsClose}
          onClick={props.onClose}
        >
          ×
        </button>
      </header>
      <div className="elysion-comments__body">
        {pending && (
          <section className="elysion-comment-new" aria-label={t.commentsNew}>
            <p className="elysion-comment-where static">
              {props.describeAnchor(pending) ??
                ('elementId' in pending ? t.commentOnElement : t.commentOnPoint)}
            </p>
            <Composer
              autoFocus
              placeholder={t.commentPlaceholder}
              sendLabel={t.commentSend}
              directory={props.directory}
              search={props.search}
              onSubmit={props.onStart}
              onCancel={props.onCancelNew}
            />
          </section>
        )}
        {props.placing && !pending && (
          <p className="elysion-comment-note" role="status">
            {t.commentsPlaceHint}
          </p>
        )}
        {threads.length === 0 && !pending && !props.placing && (
          <p className="elysion-comment-note">{t.commentsEmpty}</p>
        )}
        {(mine.size > 0 || props.mentionsOnly) && (
          <button
            type="button"
            className="elysion-comment-button elysion-comment-filter"
            aria-pressed={props.mentionsOnly}
            onClick={() => props.onMentionsOnly(!props.mentionsOnly)}
          >
            {t.commentsMentionsMe(open.filter((thread) => mine.has(thread.id)).length)}
          </button>
        )}
        {props.mentionsOnly && mine.size === 0 && (
          <p className="elysion-comment-note" role="status">
            {t.commentsNoMentions}
          </p>
        )}
        {sections.map(
          ({ key, list, heading }) =>
            list.length > 0 && (
              <section key={key} aria-label={heading} hidden={shown(list).length === 0}>
                <h3>{heading}</h3>
                <ul className="elysion-comment-threads">
                  {list.map((thread) => (
                    <ThreadCard
                      key={thread.id}
                      thread={thread}
                      mentionsMe={mine.has(thread.id)}
                      props={props}
                    />
                  ))}
                </ul>
              </section>
            ),
        )}
      </div>
    </aside>
  );
}
