/**
 * "Type instead": a text chat with Ayuda for people who can't or don't want to
 * talk out loud. Uses POST /api/chat. If crisis words are typed, the server
 * replies with fixed crisis contacts instead of the AI and the chat pauses.
 * TODO(launch): decide with the clinical lead whether, and how, someone can
 * resume after saying they are safe (see docs/TODO.md).
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { COMPANION_NAME, CRISIS_LINES, FIND_A_HELPLINE, telHref } from '../shared/brand';
import { PolicyLink } from './Policy';
import { newActivityId, trackActivity } from './analytics';
import { Icon, LogoBadge } from './ui';

type Message = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
};

const STARTERS = [
  'I have been feeling anxious',
  'I need help sorting through a problem',
  'I just need someone to listen',
];

/** Modal text chat. Keeps the last 12 messages in memory only; nothing is saved. */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: 'assistant',
      content: "Hi, I'm glad you reached out. What's been on your mind today?",
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [crisisActive, setCrisisActive] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  // One usage record per chat, updated as it goes (no message content).
  const chatRef = useRef({ id: newActivityId(), startedAt: Date.now(), risk: null as string | null });

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, busy]);

  const send = async (value: string) => {
    const content = value.trim();
    if (!content || busy || crisisActive) return;

    const nextMessages = [...messages, { id: Date.now(), role: 'user' as const, content }];
    setMessages(nextMessages);
    setInput('');
    setError('');
    setBusy(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextMessages.slice(-12).map(({ role, content: text }) => ({ role, content: text })),
        }),
      });
      const result = await response.json() as { reply?: string; crisis?: boolean; risk?: string; error?: string };
      if (!response.ok || !result.reply) {
        throw new Error(result.error || 'The reply could not be generated. Please try again.');
      }
      setMessages((current) => [...current, {
        id: Date.now() + 1,
        role: 'assistant',
        content: result.reply!,
      }]);
      if (result.crisis) setCrisisActive(true);
      if (result.risk) chatRef.current.risk ??= result.risk;
      const chat = chatRef.current;
      trackActivity({
        kind: 'chat', id: chat.id, startedAt: chat.startedAt, risk: chat.risk,
        durationSec: Math.round((Date.now() - chat.startedAt) / 1000),
        turns: nextMessages.filter((m) => m.role === 'user').length,
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void send(input);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void send(input);
    }
  };

  return (
    <div className="chat-scrim" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="chat-window" role="dialog" aria-modal="true" aria-labelledby="chat-title">
        <header className="chat-header">
          <LogoBadge size={42} />
          <div className="chat-header-copy">
            <h2 id="chat-title">Chat with {COMPANION_NAME}</h2>
            <span><span className="online-dot" /> Here with you</span>
          </div>
          <button type="button" className="icon-button chat-close" onClick={onClose} aria-label="Close conversation">
            <Icon>close</Icon>
          </button>
        </header>
        <div className="chat-notice">
          <Icon>lock</Icon>
          Messages are sent to an AI service to generate replies and are not stored by this app. Please avoid names or identifying details.
        </div>
        <div className="chat-messages" role="log" aria-live="polite" aria-label="Conversation">
          {messages.map((message) => (
            <div className={`message-row ${message.role}`} key={message.id}>
              {message.role === 'assistant' && <span className="message-avatar"><Icon>spa</Icon></span>}
              <p className="message-bubble">{message.content}</p>
            </div>
          ))}
          {messages.length === 1 && !busy && (
            <div className="starter-prompts" aria-label="Conversation starters">
              {STARTERS.map((starter) => (
                <button key={starter} type="button" onClick={() => void send(starter)}>{starter}</button>
              ))}
            </div>
          )}
          {busy && (
            <div className="message-row assistant" aria-label="Writing a response">
              <span className="message-avatar"><Icon>spa</Icon></span>
              <p className="message-bubble typing"><span /><span /><span /></p>
            </div>
          )}
          <div ref={endRef} />
        </div>
        {error && <p className="chat-error" role="alert">{error}</p>}
        {crisisActive ? (
          <div className="crisis-resources">
            <strong>This chat is paused. Please reach out to a person now.</strong>
            {CRISIS_LINES.map((line) => (
              <a key={line.phone} href={telHref(line.phone)}>{line.label}: {line.phone}</a>
            ))}
            <a href={FIND_A_HELPLINE} target="_blank" rel="noreferrer">Outside Ghana: findahelpline.com <Icon>open_in_new</Icon></a>
          </div>
        ) : (
          <>
            <form className="chat-compose" onSubmit={submit}>
              <label className="sr-only" htmlFor="chat-input">Your message</label>
              <textarea
                id="chat-input"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Write what feels comfortable…"
                rows={2}
                maxLength={2000}
                disabled={busy}
              />
              <button className="send-button" type="submit" disabled={busy || !input.trim()} aria-label="Send message">
                <Icon>arrow_upward</Icon>
              </button>
              <span className="compose-hint">Enter to send · Shift + Enter for a new line</span>
            </form>
            <p className="chat-footnote">{COMPANION_NAME} is an AI wellbeing companion, not a therapist or emergency service. By chatting you accept the <PolicyLink>Safeguarding policy & terms</PolicyLink>.</p>
          </>
        )}
      </section>
    </div>
  );
}
