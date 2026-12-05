/**
 * Safety helpers shared by the text chat, the voice session and tests.
 *
 * - isCrisisMessage: a keyword tripwire for suicide/self-harm language. It is a
 *   safety net, not a clinical risk assessment.
 * - CRISIS_RESPONSE: the fixed reply the text chat sends instead of calling the AI.
 * - parseChatMessages: validates chat history sent by the browser.
 */
export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

/** Sent instead of an AI reply when the text chat detects crisis language. */
export const CRISIS_RESPONSE = [
  "Thank you for telling me. I'm glad you reached out. I can't provide crisis care, but you deserve immediate human support.",
  'If you may act on these thoughts or cannot stay safe, call your local emergency number or go to the nearest emergency department now. If possible, move near someone you trust and tell them plainly that you need help.',
  'In Ghana, call the Mental Health Authority helpline free on 0800 678 678, or 112 in an emergency. Outside Ghana, find a local crisis line at https://findahelpline.com.',
  'This message was not sent to the AI model.',
].join('\n\n');

/** Keyword tripwire for suicide and self-harm language (case- and Unicode-normalised). */
export function isCrisisMessage(text: string): boolean {
  const normalized = text.normalize('NFKC').toLowerCase();
  return /\b(?:suicid(?:e|al)|kill myself|end my life|self[- ]harm|hurt myself|harm myself|want to die|don't want to live|cannot stay safe|can't stay safe)\b/i.test(normalized);
}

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
