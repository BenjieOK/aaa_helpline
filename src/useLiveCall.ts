/**
 * useLiveCall: runs one Gemini Live session from the browser.
 *
 * 1. Gets a single-use token and a session ticket from POST /api/live-token.
 * 2. Connects to Gemini Live, streams the microphone (16 kHz PCM) and, while the
 *    camera is on, one JPEG frame per second.
 * 3. Plays Ayuda's audio, keeps the live transcript, watches for crisis words,
 *    and answers her find_counsellors tool calls from the shared directory.
 * 4. On End session, builds the summary (duration, transcript, suggestions,
 *    ticket) used for the email form.
 */
import { GoogleGenAI, Modality, type FunctionCall, type LiveServerMessage, type Session } from '@google/genai';
import { useCallback, useEffect, useRef, useState } from 'react';
import { detectRisk, type RiskKind } from '../server/safety';
import { newActivityId } from './analytics';
import { BRAND, COMPANION_NAME } from '../shared/brand';
import { matchCounsellors, nextOpening, type CounsellorMatch, type MatchRequest } from '../shared/counsellors';
import { AudioPlayer, INPUT_MIME, MicCapture } from './audio';
import { appendCaption, greetingNote, type Caption } from './liveText';

export type { Caption } from './liveText';
export type CallStatus = 'idle' | 'connecting' | 'live';
export type SessionSummary = {
  /** Random id for analytics and feedback when there is no ticket. */
  id: string;
  topic?: string;
  /** The most serious risk the keyword check heard, if any. */
  risk: RiskKind | null;
  startedAt: number;
  durationSec: number;
  transcript: Caption[];
  counsellors: CounsellorMatch[];
  ticket: string | null;
};

const MAX_TRANSCRIPT = 600;
const FRAME_EVERY_MS = 1000;

function micErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return `Microphone access was blocked. Allow the microphone in your browser settings to talk with ${COMPANION_NAME}, or choose “Type instead”.`;
    if (error.name === 'NotFoundError') return 'No microphone was found. Connect one and try again, or choose “Type instead”.';
  }
  return error instanceof Error ? error.message : 'The session could not start. Please try again.';
}

type Options = {
  /** Returns a base64 JPEG of the camera, or null when the camera is off. */
  captureFrame: () => string | null;
};

/** See the file header. Returns session state plus start/end/mute actions and a loudness reader for the sphere. */
export function useLiveCall({ captureFrame }: Options) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [speaking, setSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [counsellors, setCounsellors] = useState<CounsellorMatch[]>([]);
  const [crisis, setCrisis] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [summary, setSummary] = useState<SessionSummary | null>(null);

  const sessionRef = useRef<Session | null>(null);
  const micRef = useRef<MicCapture | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const endingRef = useRef(false);
  const userTurnRef = useRef('');
  const nextId = useRef(1);
  const ticketRef = useRef<string | null>(null);
  const startedAtRef = useRef<number | null>(null);
  const captionsRef = useRef<Caption[]>([]);
  /** Whether the last caption's turn is still open (false after Ayuda finishes or is interrupted). */
  const turnOpenRef = useRef(false);
  const counsellorsRef = useRef<CounsellorMatch[]>([]);
  const topicRef = useRef<string | undefined>(undefined);
  const riskRef = useRef<RiskKind | null>(null);
  const captureRef = useRef(captureFrame);
  captureRef.current = captureFrame;

  /** Stop audio, close the session, and show the summary if the person was connected. */
  const finish = useCallback(() => {
    micRef.current?.stop();
    playerRef.current?.close();
    try { sessionRef.current?.close(); } catch { /* already closed */ }
    micRef.current = null;
    playerRef.current = null;
    sessionRef.current = null;

    const began = startedAtRef.current;
    if (began) {
      setSummary({
        id: newActivityId(),
        topic: topicRef.current,
        risk: riskRef.current,
        startedAt: began,
        durationSec: Math.round((Date.now() - began) / 1000),
        transcript: captionsRef.current,
        counsellors: counsellorsRef.current,
        ticket: ticketRef.current,
      });
    }
    startedAtRef.current = null;
    setSpeaking(false);
    setMuted(false);
    setStartedAt(null);
    setStatus('idle');
  }, []);

  const addCaption = useCallback((role: Caption['role'], text: string) => {
    if (!text) return;
    const next = appendCaption(captionsRef.current, role, text, turnOpenRef.current, () => nextId.current++, MAX_TRANSCRIPT);
    turnOpenRef.current = true;
    if (next === captionsRef.current) return;
    captionsRef.current = next;
    setCaptions(next);
  }, []);

  const handleToolCalls = useCallback((calls: FunctionCall[]) => {
    const responses = calls.map((call) => {
      if (call.name !== 'find_counsellors') {
        return { id: call.id, name: call.name, response: { error: 'Unknown tool' } };
      }
      const args = (call.args ?? {}) as Partial<MatchRequest>;
      const matches = matchCounsellors({
        concerns: Array.isArray(args.concerns) ? args.concerns.map(String) : [],
        format: typeof args.format === 'string' ? args.format : undefined,
        language: typeof args.language === 'string' ? args.language : undefined,
        urgent: args.urgent === true,
        maxPriceGhs: typeof args.maxPriceGhs === 'number' ? args.maxPriceGhs : undefined,
      });
      counsellorsRef.current = matches;
      setCounsellors(matches);
      return {
        id: call.id,
        name: call.name,
        response: {
          shownOnScreen: true,
          counsellors: matches.map((c) => ({
            name: c.name, title: c.title, why: c.reason, languages: c.languages, formats: c.formats,
            feeGhs: c.priceGhs, sessionMinutes: c.sessionMinutes, slidingScale: c.slidingScale,
            rating: c.rating, reviewCount: c.reviewCount,
            nextOpening: nextOpening(c)?.label ?? 'no openings this week',
            crisisTrained: c.crisisTrained,
          })),
          note: matches.length
            ? `Verified professionals. Profiles, availability and reviews are on screen; the person can review full profiles and book in the ${BRAND.org} app.`
            : `No close match in the directory. Do not invent anyone. Suggest browsing the directory (the people icon), or their doctor or clinic.`,
        },
      };
    });
    sessionRef.current?.sendToolResponse({ functionResponses: responses });
  }, []);

  const onMessage = useCallback((message: LiveServerMessage) => {
    const content = message.serverContent;
    if (content?.interrupted) playerRef.current?.interrupt();

    for (const part of content?.modelTurn?.parts ?? []) {
      if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
        playerRef.current?.enqueue(part.inlineData.data);
      }
    }

    if (message.toolCall?.functionCalls?.length) handleToolCalls(message.toolCall.functionCalls);

    const heard = content?.inputTranscription?.text;
    if (heard) {
      userTurnRef.current += heard;
      addCaption('user', heard);
      // A safety net alongside the model's own instructions: show crisis
      // contacts on screen as soon as risk words are heard.
      const risk = detectRisk(userTurnRef.current);
      if (risk) {
        riskRef.current ??= risk;
        setCrisis(true);
      }
    }

    // The person's speech for this turn is complete: their next words start a new caption.
    if (content?.inputTranscription?.finished) turnOpenRef.current = false;

    const said = content?.outputTranscription?.text;
    if (said) {
      userTurnRef.current = '';
      addCaption('assistant', said);
    }

    // Ayuda finished or was interrupted: her next words start a new caption,
    // so back-to-back turns don't pile into one long caption.
    if (content?.turnComplete || content?.interrupted || content?.generationComplete) turnOpenRef.current = false;

    if (message.goAway) {
      setNotice('This session is reaching its time limit and will end soon. You are welcome to start a new one.');
    }
  }, [addCaption, handleToolCalls]);

  const endCall = useCallback(() => {
    endingRef.current = true;
    finish();
  }, [finish]);

  /**
   * `checkIn` is an optional one-line mood check-in to mention in the greeting
   * (see mood.ts); `topic` is a starter topic the person picked (see liveText.ts).
   */
  const startCall = useCallback(async ({ checkIn, topic }: { checkIn?: string; topic?: string } = {}) => {
    if (status !== 'idle') return;
    setError('');
    setNotice('');
    setCaptions([]);
    setCounsellors([]);
    setSummary(null);
    setCrisis(false);
    captionsRef.current = [];
    turnOpenRef.current = false;
    counsellorsRef.current = [];
    userTurnRef.current = '';
    topicRef.current = topic;
    riskRef.current = null;
    ticketRef.current = null;
    startedAtRef.current = null;
    endingRef.current = false;
    setStatus('connecting');

    // Audio contexts must be created during the click, before any await.
    const player = new AudioPlayer();
    const mic = new MicCapture();
    playerRef.current = player;
    micRef.current = mic;
    void player.resume();

    try {
      const response = await fetch('/api/live-token', { method: 'POST' });
      const result = await response.json().catch(() => ({})) as { token?: string; model?: string; ticket?: string | null; error?: string };
      if (!response.ok || !result.token || !result.model) {
        throw new Error(result.error || 'The voice service could not start a session. Please try again.');
      }
      if (endingRef.current) return;
      ticketRef.current = result.ticket ?? null;

      const ai = new GoogleGenAI({ apiKey: result.token, httpOptions: { apiVersion: 'v1alpha' } });
      const session = await ai.live.connect({
        model: result.model,
        // The server locks the real configuration (voice, prompt, tools) into the token.
        config: { responseModalities: [Modality.AUDIO] },
        callbacks: {
          onmessage: onMessage,
          onerror: () => setError('The connection had a problem. Please try starting the session again.'),
          onclose: (event) => {
            if (!endingRef.current) {
              endingRef.current = true;
              setNotice(event.reason ? `The session ended: ${event.reason}` : 'The session ended.');
              finish();
            }
          },
        },
      });
      if (endingRef.current) {
        session.close();
        return;
      }
      sessionRef.current = session;

      await mic.start((data) => {
        sessionRef.current?.sendRealtimeInput({ audio: { data, mimeType: INPUT_MIME } });
      });
      if (endingRef.current) return;

      const now = Date.now();
      startedAtRef.current = now;
      setStartedAt(now);
      setStatus('live');
      session.sendRealtimeInput({ text: greetingNote({ checkIn, topic }) });
    } catch (startError) {
      if (endingRef.current) return;
      endingRef.current = true;
      finish();
      setError(micErrorMessage(startError));
    }
  }, [finish, onMessage, status]);

  const toggleMute = useCallback(() => {
    const mic = micRef.current;
    if (!mic) return;
    mic.muted = !mic.muted;
    setMuted(mic.muted);
    if (mic.muted) sessionRef.current?.sendRealtimeInput({ audioStreamEnd: true });
  }, []);

  // "Speaking" follows actual playback, not message arrival.
  useEffect(() => {
    if (status !== 'live') return;
    const timer = window.setInterval(() => setSpeaking(Boolean(playerRef.current?.playing)), 120);
    return () => window.clearInterval(timer);
  }, [status]);

  // While the camera is on, Ayuda sees about one frame a second.
  useEffect(() => {
    if (status !== 'live') return;
    const timer = window.setInterval(() => {
      const frame = captureRef.current();
      if (frame) sessionRef.current?.sendRealtimeInput({ video: { data: frame, mimeType: 'image/jpeg' } });
    }, FRAME_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [status]);

  // Hang up cleanly if the page is closed mid-session.
  useEffect(() => () => {
    endingRef.current = true;
    try { sessionRef.current?.close(); } catch { /* ignore */ }
    micRef.current?.stop();
    playerRef.current?.close();
  }, []);

  const getLevel = useCallback(() => {
    const player = playerRef.current;
    if (player?.playing) return player.level();
    return (micRef.current?.level ?? 0) * 0.7;
  }, []);

  return {
    status, speaking, muted, error, notice, captions, counsellors, crisis, startedAt, summary,
    startCall, endCall, toggleMute, getLevel,
    dismissNotice: () => { setNotice(''); setError(''); },
    showCrisis: () => setCrisis(true),
    hideCrisis: () => setCrisis(false),
    clearSummary: () => setSummary(null),
    clearCounsellors: () => setCounsellors([]),
  };
}
