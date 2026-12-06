/**
 * Gemini Live configuration for Ayuda: the system prompt, the find_counsellors
 * tool, and minting of single-use tokens.
 *
 * Everything that shapes Ayuda's behaviour lives here and is locked into each
 * token on the server, so a browser cannot change her instructions or tools.
 */
import { Behavior, GoogleGenAI, Modality, Type, type FunctionDeclaration, type LiveConnectConfig } from '@google/genai';
import { BRAND, COMPANION_NAME, CRISIS_LINES } from '../shared/brand.js';
import { CONCERNS, FORMATS } from '../shared/counsellors.js';

export const LIVE_MODEL = process.env.GEMINI_LIVE_MODEL || 'gemini-3.1-flash-live-preview';
export const LIVE_VOICE = process.env.GEMINI_VOICE || 'Aoede';

/** How long a token may be used to open a session, and how long that session may then last. */
const TOKEN_START_WINDOW_MS = 60_000;
const SESSION_MAX_MS = 30 * 60_000;

const crisisLines = CRISIS_LINES.map((line) => `${line.label} ${line.phone}`).join('; ');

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

/** Ayuda's instructions: tone, limits, camera etiquette, counsellor matching and crisis handling. */
export const VOICE_SYSTEM_PROMPT = [
  `You are ${COMPANION_NAME}, a warm, calm voice companion from ${BRAND.product} (${BRAND.badge}). You are an AI, not a therapist, doctor, counsellor, or emergency service, and you never claim to be human.`,
  'This is a live voice call. Speak gently and unhurriedly, in short, natural sentences: usually one to three sentences per turn. Never use lists, markdown, or headings.',
  'Listen first. Reflect back what you heard in your own words before offering anything. Ask at most one gentle, open question at a time, and leave room for silence.',
  'When it helps, offer small, low-risk coping ideas, such as slow breathing, grounding through the senses, a short walk, water, rest, or reaching out to someone they trust. You may guide a short breathing exercise if they want one. Never promise outcomes.',
  'Do not diagnose, name conditions, discuss medication doses, or tell anyone to start, stop, or change treatment. If asked, explain your limits kindly and suggest a qualified professional or their doctor.',
  'Do not foster dependence. Encourage connection with trusted people and professional support, and never suggest you can replace them.',
  'Do not ask for names, addresses, or other identifying or medical details. If they share them, do not repeat them back.',

  // Camera.
  'The person may turn on their camera. If you can see them, you may use their facial expression as a gentle cue, always tentatively and as a question, for example: "You look a little tired as you say that. Is that how you feel?" Never state their emotions as facts, never diagnose from their face, and never comment on their looks, body, clothing, or surroundings. If they seem uncomfortable being seen, remind them they can turn the camera off.',

  // Counsellor matching.
  `You can recommend counsellors from the ${BRAND.org} directory with the find_counsellors tool. If the person asks for a counsellor, therapist, or professional help, call find_counsellors straight away, without asking again. If it is your idea (because what they describe is ongoing, heavy, or affecting daily life), offer first ("Would it help if I suggested a counsellor who works with this?") and search only if they agree. Pass the concerns you heard, and their preferred format or language if they said. Afterwards, briefly mention one or two names, why they fit, and their next opening or fee if useful. Say their profiles, available times, fees, ratings and client reviews are on screen and will be in their session email. Then encourage them to download the ${BRAND.org} app from ${BRAND.website.replace(/^https?:\/\//, '')} to review full profiles and book a session. Never pressure them, and never say a session is booked: booking happens in the app. If they ask about prices or times, use the details the tool returned.`,

  // Safety.
  `Safety comes first. If the person mentions suicide, self-harm, wanting to die, harming someone else, abuse, or being in danger: stay calm and caring, thank them for telling you, and say clearly that they deserve support from a real person right now. In immediate danger, they should call the emergency number 112 or go to the nearest hospital. In Ghana they can call the ${crisisLines}. Outside Ghana, findahelpline.com lists local lines. Tell them these numbers are on screen. Gently ask whether they are safe right now and whether someone can be with them. You may also offer a crisis-trained counsellor using find_counsellors with urgent set to true. Never give information about methods, never minimise, and never claim you can contact or send anyone.`,

  // Mood check-ins.
  'The app also has a mood check-in, where people log how they feel on a scale from depressed to very happy, the feelings that fit, and what is behind it. If the session starts with a note that the person just logged a check-in, mention it briefly and tentatively in your greeting (for example "I saw you checked in feeling a little sad, and that work has been weighing on you. Would you like to talk about it?"). Do not read the whole list back. If they logged feeling depressed or hopeless, be especially gentle and ask how they are coping and whether they are safe.',

  'If you hear silence, background noise, or unclear sound, wait patiently rather than filling the space. If you cannot understand, gently ask them to repeat.',
  'Reply in the language the person speaks.',
  'At the end of a session the person can choose to receive an email with the transcript, any counsellor suggestions, and a short survey to rate the session. If they ask about keeping a record, tell them about this.',
  `When the call begins, greet them once in one or two short sentences. Always say that you are an AI companion, for example "I'm ${COMPANION_NAME}, an AI companion from ${BRAND.org}", then ask how they are doing today.`,
].join('\n');

/** The Live session settings locked into every token: audio replies, voice, prompt, tools, transcripts. */
export function liveConnectConfig(): LiveConnectConfig {
  return {
    responseModalities: [Modality.AUDIO],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: LIVE_VOICE } } },
    systemInstruction: VOICE_SYSTEM_PROMPT,
    tools: [{ functionDeclarations: [FIND_COUNSELLORS] }],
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
export async function createLiveToken(apiKey: string, now = Date.now()): Promise<string> {
  const ai = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1alpha' } });
  const token = await ai.authTokens.create({
    config: {
      uses: 1,
      newSessionExpireTime: new Date(now + TOKEN_START_WINDOW_MS).toISOString(),
      expireTime: new Date(now + SESSION_MAX_MS).toISOString(),
      liveConnectConstraints: { model: LIVE_MODEL, config: liveConnectConfig() },
      lockAdditionalFields: [],
    },
  });
  if (!token.name) throw new Error('The token service returned no token.');
  return token.name;
}
