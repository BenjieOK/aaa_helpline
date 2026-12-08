/**
 * Safety helpers shared by the text chat, the voice session and tests.
 *
 * - detectRisk / isCrisisMessage: keyword tripwires for suicide, self-harm,
 *   harm to others, abuse and medical emergencies. A safety net, not a
 *   clinical risk assessment. TODO(launch): have a clinician review the
 *   patterns and replies, and add Twi, Ga, Ewe and Pidgin phrasings with
 *   native speakers (see docs/TODO.md).
 * - RISK_RESPONSES: the fixed replies the text chat sends instead of calling the AI.
 * - parseChatMessages: validates chat history sent by the browser.
 */
import { CRISIS_LINES, FIND_A_HELPLINE } from '../shared/brand.js';

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type RiskKind = 'suicide' | 'self_harm' | 'harm_to_others' | 'abuse' | 'medical';

const lines = CRISIS_LINES.map((line) => `${line.label} ${line.phone}`).join(', ');
const NOT_SENT = 'This message was not sent to the AI model.';

/**
 * Fixed replies the text chat sends instead of calling the AI, one per kind of
 * risk. They follow safe-messaging practice: calm, direct, no method details,
 * and a clear route to a real person.
 */
export const RISK_RESPONSES: Record<RiskKind, string> = {
  suicide: [
    "Thank you for telling me. I'm really glad you reached out, and I'm sorry you're carrying this. You deserve support from a real person right now.",
    'If you might act on these thoughts or cannot keep yourself safe, call 112 or go to the nearest hospital emergency department now. If you can, move away from anything you could use to hurt yourself, and go to or call someone you trust and tell them plainly that you need help.',
    `In Ghana you can call the ${lines}. The Mental Health Authority line is free and confidential. Outside Ghana, find a local line at ${FIND_A_HELPLINE}.`,
    NOT_SENT,
  ].join('\n\n'),
  self_harm: [
    "Thank you for telling me. Wanting to hurt yourself usually means you're in a lot of pain, and you deserve care and support, not judgement.",
    'If you have hurt yourself and the injury is serious, or you feel you might act now, call 112 or ambulance 193, or go to the nearest hospital. If you can, put distance between yourself and anything you could use, and reach out to someone you trust.',
    `In Ghana you can call the ${lines}. Outside Ghana, find a local line at ${FIND_A_HELPLINE}.`,
    NOT_SENT,
  ].join('\n\n'),
  harm_to_others: [
    "Thank you for being honest about this. Feelings this strong can be frightening, and it took courage to say it.",
    'If you feel you might hurt someone, please put distance between you and them now, step away from anything that could be used as a weapon, and call 112 or the police on 191 if anyone is in danger.',
    `For support with what you're feeling, you can call the Mental Health Authority helpline on 0800 678 678, or speak with a counsellor. Outside Ghana, find a local line at ${FIND_A_HELPLINE}.`,
    NOT_SENT,
  ].join('\n\n'),
  abuse: [
    "Thank you for telling me. What is happening to you is not your fault, and you deserve to be safe.",
    "If you are in danger right now, call 112 or the police on 191. In Ghana, the Police Domestic Violence and Victim Support Unit (DOVVSU) helps people experiencing abuse or violence. If you're under 18, please tell a trusted adult such as a teacher, relative or school counsellor.",
    `For emotional support you can call the Mental Health Authority helpline on 0800 678 678. Outside Ghana, find a local line at ${FIND_A_HELPLINE}.`,
    NOT_SENT,
  ].join('\n\n'),
  medical: [
    'This could be a medical emergency. Please call 112 or ambulance 193 now, or go to the nearest hospital emergency department straight away.',
    'If possible, tell someone near you what has happened so they can stay with you. If you took tablets or something else, keep the packet to show the medical team.',
    NOT_SENT,
  ].join('\n\n'),
};

/** The original suicide reply, kept for existing callers. */
export const CRISIS_RESPONSE = RISK_RESPONSES.suicide;

/**
 * Keyword tripwires. They are a safety net, not a risk assessment: they err on
 * the side of showing help, while avoiding common figures of speech such as
 * "this job is killing me" or "I'm dying to see you".
 */
const RISK_PATTERNS: [RiskKind, RegExp][] = [
  ['medical', /\b(?:overdos(?:e|ed|ing)|took (?:[1-9]\d+|too many|a lot of|all (?:of )?(?:my|the)) (?:\w+ )?(?:pills|tablets|meds|medicines?|paracetamol|painkillers)|swallowed (?:pills|tablets|poison|bleach)|drank (?:poison|bleach))\b/],
  ['suicide', /\b(?:suicid(?:e|al)|kill(?:ing)? myself|end(?:ing)? (?:my life|it all)|tak(?:e|ing) my (?:own )?life|(?:want|wanted|wanna|going) to die|(?:don'?t|do not) want to (?:live|be alive|be here anymore|exist|wake up)|better off dead|(?:be|are) better off without me|how many (?:\w+ )?(?:pills|tablets|paracetamol|painkillers) (?:would|will|does) it take|wish i (?:was|were) dead|no reason to live|(?:no point|not worth) (?:in )?living|can'?t go on|cannot go on|(?:can'?t|cannot) (?:stay|keep myself) safe|hang myself|jump off (?:a|the) (?:bridge|building)|poison myself|kms)\b/],
  ['self_harm', /\b(?:self[- ]?harm(?:ing)?|(?:hurt(?:ing)?|harm(?:ing)?|cut(?:ting)?|burn(?:ing)?) myself)\b/],
  ['harm_to_others', /\b(?:(?<!(?:don'?t|do not|never|not) )(?:want|going|gonna|about) to (?:kill|hurt|stab|shoot) (?:him|her|them|someone|somebody|everyone|my \w+)(?!'?s? (?:feelings|chances|pride))|kill (?:him|her|them|someone|somebody|everyone)\b(?! with kindness))/],
  ['abuse', /\b(?:(?:he|she|they|my (?:husband|wife|partner|boyfriend|girlfriend|father|mother|dad|mum|mom|uncle|aunt|stepfather|stepmother|brother|sister|teacher|boss)) (?:beats|hits|slaps|rapes|raped|abuses|abused|is abusing|is beating|keeps hitting|touches|touched) me|(?:i (?:was|am|am being|got|have been) )(?:raped|sexually abused|abused|assaulted|beaten)|domestic violence|sexual(?:ly)? abus(?:e|ed))\b/],
];

/** The most urgent kind of risk the text mentions, or null. */
export function detectRisk(text: string): RiskKind | null {
  const normalized = text.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'");
  for (const [kind, pattern] of RISK_PATTERNS) if (pattern.test(normalized)) return kind;
  return null;
}

/** True when the text mentions any risk that should bring up crisis support. */
export const isCrisisMessage = (text: string): boolean => detectRisk(text) !== null;

/** Validates chat history from the browser: 1–12 user/assistant messages, each ≤ 2,000 characters, ending with the user. */
export function parseChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 12) return null;

  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (
      typeof item !== 'object'
      || item === null
      || !('role' in item)
      || !('content' in item)
      || (item.role !== 'user' && item.role !== 'assistant')
      || typeof item.content !== 'string'
      || item.content.trim().length === 0
      || item.content.length > 2000
    ) {
      return null;
    }
    messages.push({ role: item.role, content: item.content.trim() });
  }

  if (messages.at(-1)?.role !== 'user') return null;
  return messages;
}
