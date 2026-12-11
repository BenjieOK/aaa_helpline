/**
 * Gemini Live configuration for Ayuda: the system prompt (from companion.ts),
 * the find_counsellors tool (only while the directory has people), and minting
 * of single-use tokens.
 *
 * Everything that shapes Ayuda's behaviour lives here and is locked into each
 * token on the server, so a browser cannot change her instructions or tools.
 */
import { Behavior, GoogleGenAI, Modality, Type, type FunctionDeclaration, type LiveConnectConfig } from '@google/genai';
import { BRAND } from '../shared/brand.js';
import { CONCERNS, DIRECTORY_OPEN, FORMATS } from '../shared/counsellors.js';
import { voiceInstructions, type PromptContext } from './companion.js';

/** Model and voice come from the Care Console settings (settings.ts), with environment defaults. */
export type LiveChoice = { model: string; voice: string };

/** How long a token may be used to open a session, and how long that session may then last. */
const TOKEN_START_WINDOW_MS = 60_000;
const SESSION_MAX_MS = 30 * 60_000;

/**
 * The tool Ayuda calls to recommend professionals. NON_BLOCKING lets her keep
 * talking while the browser looks up matches (useLiveCall answers the call).
 */
export const FIND_COUNSELLORS: FunctionDeclaration = {
  name: 'find_counsellors',
  description: `Search the ${BRAND.org} directory of counsellors, therapists, psychologists, psychiatrists and coaches for people who fit the person's needs. Returns each match's fee, rating, review count and next opening. The matches are shown on screen with full profiles, available times and client reviews.`,
  behavior: Behavior.NON_BLOCKING,
  parameters: {
    type: Type.OBJECT,
    properties: {
      concerns: {
        type: Type.ARRAY,
        description: 'What the person would like help with, most important first.',
        items: { type: Type.STRING, enum: [...CONCERNS] },
      },
      format: { type: Type.STRING, enum: [...FORMATS], description: 'Preferred session format, if they said.' },
      language: { type: Type.STRING, description: 'Preferred language, if they said, e.g. Twi.' },
      urgent: { type: Type.BOOLEAN, description: 'True if they need support soon or mentioned risk.' },
      maxPriceGhs: { type: Type.NUMBER, description: 'Most they can pay per session in Ghana cedis, if they said.' },
    },
    required: ['concerns'],
  },
};

/**
 * The Live session settings locked into every token: audio replies, voice,
 * prompt, tools, transcripts. Ayuda's instructions (companion.ts, shared with
 * the text chat) are built for this moment: date and time, launch date, and
 * whether the directory has anyone. find_counsellors is offered only when it does.
 */
export function liveConnectConfig(voice = 'Aoede', ctx: PromptContext = {}): LiveConnectConfig {
  const directoryOpen = ctx.directoryOpen ?? DIRECTORY_OPEN;
  return {
    responseModalities: [Modality.AUDIO],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    systemInstruction: voiceInstructions({ ...ctx, directoryOpen }),
    ...(directoryOpen ? { tools: [{ functionDeclarations: [FIND_COUNSELLORS] }] } : {}),
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    // Lets calls run past the default audio-session length by summarising older context.
    contextWindowCompression: { slidingWindow: {} },
  };
}

/**
 * Creates a single-use, short-lived Live API token. The model, voice, tools and
 * system prompt are locked into the token, so the browser can open exactly this
 * kind of session and nothing else. GEMINI_API_KEY never leaves the server.
 */
export async function createLiveToken(apiKey: string, choice: LiveChoice, now = Date.now(), ctx: Omit<PromptContext, 'now'> = {}): Promise<string> {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1alpha' } });
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      newSessionExpireTime: new Date(now + TOKEN_START_WINDOW_MS).toISOString(),
      expireTime: new Date(now + SESSION_MAX_MS).toISOString(),
      liveConnectConstraints: { model: choice.model, config: liveConnectConfig(choice.voice, { ...ctx, now: new Date(now) }) },
      lockAdditionalFields: [],
    },
  });
  if (!token.name) throw new Error('The token service returned no token.');
  return token.name;
}
