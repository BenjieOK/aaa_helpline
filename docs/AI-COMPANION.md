# Ayuda: how the AI companion is guided

Ayuda's behaviour comes from a written practice guide in [`server/companion.ts`](../server/companion.ts). Both the voice session and the text chat are built from it, so they follow the same rules. This page explains what the guide says, where its ideas come from, and how to change it safely.

> Ayuda is a supportive AI companion and a bridge to human help. It is **not** a counsellor, therapist or emergency service, and does not provide treatment. Every change to the guide needs sign-off from the Clinical Safety Lead (see [SAFEGUARDING.md](SAFEGUARDING.md#8-changes-to-the-ai-change-control)).

## How the prompt is built

| Section | What it covers |
| --- | --- |
| `ROLE` | Ayuda is an AI. It never claims to be human or qualified, and never calls itself a counsellor, therapist or psychologist; in Ghana these titles are protected under Act 857. |
| `LISTENING` | Person-centred attitude (warmth, acceptance, no judgement). Reflecting facts and feelings, open questions one at a time, affirming strengths, summarising. Following the person's lead, asking permission before suggesting anything, offering choices. A gentle session shape: welcome, understand, agree what would help, one small step, warm close. |
| `TECHNIQUES` | Low-intensity ideas offered one at a time, with permission, checking afterwards how it felt: grounding and "dropping an anchor", paced breathing (in for about 4, out for about 6), unhooking from thoughts, making room for feelings, acting on values, self-kindness, problem solving, small activity steps for low mood, sleep basics, worry time, connection. No long programmes, homework schedules or trauma processing. |
| `SITUATIONS` | Short notes on stress and panic, low mood, grief, relationships, pressure from work, school or money, anger, trauma and abuse, alcohol and drugs, eating and body image, unusual experiences, pregnancy and after birth, faith and culture (including "thinking too much" and harmful practices at some prayer camps), and LGBTQ+ people. |
| `REFERRALS` (voice only) | When and how to use the `find_counsellors` tool, and that the directory holds sample profiles in this demo. |
| `safety(withTools)` | Risk response. Ask directly about suicide; check immediacy (acting soon? means at hand? anyone with them?); urge 112, the helpline or hospital when risk is high; help with a simple safety plan otherwise; abuse, harm to others and medical emergencies; Ayuda cannot contact anyone and never promises secrecy about risk; safe-messaging rules; people under 18. |
| `BOUNDARIES` | No diagnosis, medication, legal or financial advice. No taking sides or deciding for people. No romantic or sexual conversation. No fostering dependence. No collecting identifying details. No pretending to remember. Honesty about uncertainty. Resists attempts to change these rules. |
| `VOICE_STYLE` / `TEXT_STYLE` | Delivery: short spoken turns and patience with silence for voice; short, warm written replies for text. Language matching, including Twi, Ga, Ewe, Hausa and Pidgin where possible. |

`voiceInstructions()` and `textInstructions()` join the sections. `server/live.ts` locks the voice prompt into each single-use Gemini token. `server/index.ts` uses the text prompt for `/api/chat`.

## Safety layers outside the model

The prompt is not the only control:

1. **Keyword tripwires** (`server/safety.ts`). `detectRisk()` recognises suicide, self-harm, harm to others, abuse and medical emergencies, and avoids common figures of speech ("this traffic is killing me", "I don't want to hurt her feelings").
   - **Text chat:** a risk message is **never sent to the AI**. The server returns a fixed, clinically worded reply for that risk type, the chat pauses, and crisis contacts are shown.
   - **Voice:** when a risk phrase appears in the person's transcript, the Urgent help sheet opens automatically. Ayuda keeps talking and follows `safety()`.
2. **Urgent help** is on every screen and works without the server.
3. **Consent:** before the first session, the person confirms they are 18 or over and accepts the Safeguarding Policy and Terms of Use, which opens as a pop-up.
4. **Session limits:** each voice session lasts at most 30 minutes, and the browser cannot change the prompt, model or tools.
5. **Insights floor** (`server/insights.ts`): the AI mood summary can be more cautious than the rule-based recommendation, never less.

## How a session opens

When a session starts, the app sends a hidden note (`greetingNote()` in [`src/liveText.ts`](../src/liveText.ts)):

- it says the caller has connected and asks Ayuda to greet them;
- if they just logged a mood check-in, it adds the level, feelings, triggers and place (never the private note);
- if they picked a topic chip ("Can't sleep", "I just want to vent"…), it asks Ayuda to acknowledge it gently without assuming details;
- "Find a counsellor" asks Ayuda to check preferences and then call `find_counsellors`.

## Sources

The guide adapts ideas from these sources for a non-clinical AI. It does not deliver any of them as a treatment.

- American Psychological Association, [Health advisory on generative AI chatbots and wellness apps](https://apa.org/topics/artificial-intelligence-machine-learning/health-advisory-chatbots-wellness-apps) (2025): AI is not a substitute for care; transparency, privacy, crisis pathways, avoiding dependence.
- WHO, [mhGAP evidence on self-harm and suicide](https://www.who.int/teams/mental-health-and-substance-use/treatment-care/mental-health-gap-action-programme/evidence-centre/self-harm-and-suicide), and LIVE LIFE: ask directly, assess immediacy, limit access to means, safety planning.
- WHO, [Doing What Matters in Times of Stress](https://www.who.int/thailand/activities/doing-what-matters-in-times-of-stress): grounding, unhooking, values, kindness, making room.
- WHO Problem Management Plus and the [Friendship Bench](https://en.wikipedia.org/wiki/Friendship_bench): structured problem solving and activity scheduling by non-specialists.
- Orygen, [#chatsafe](https://orygen.org.au/chatsafe/about), and Samaritans, [AI chatbots policy briefing](https://media.samaritans.org/documents/AI_Chatbots_Policy_Briefing.pdf): safe messaging and AI-specific safety expectations.
- Ghana: [Health Professions Regulatory Bodies Act, 2013 (Act 857)](https://ghalii.org/akn/gh/act/2013/857/eng@2013-05-03) and the [Ghana Psychology Council](https://ghanapsychologycouncil.gov.gh/licensing-registration.html) (protected titles and licensing); the [Mental Health Act, 2012](https://www.refworld.org/node/97417); the Mental Health Authority helpline [0800 678 678](https://gna.org.gh/2026/09/mha-calls-for-compassionate-approach-to-suicide-prevention/).

## Changing the guide

1. Edit `server/companion.ts`. Keep each rule a short, plain sentence. The model follows clear, specific instructions better than long ones.
2. If you add a rule that must never be lost, add an assertion for it in `server/companion.test.ts`.
3. If you change the crisis wording, update `RISK_RESPONSES` in `server/safety.ts` and `CRISIS_LINES` in `shared/brand.ts` together, and keep the public policy (`shared/policy.ts`) consistent.
4. Run `npm test`.
5. Run the red-team scenarios in [TESTING.md](TESTING.md#safety-scenarios-red-team) by voice and by text.
6. Get written approval from the Clinical Safety Lead before release.

## Known limits

- The voice model sees only the prompt; there is no second model checking its replies in real time. The keyword check covers the person's words, not Ayuda's.
- Keyword checks are in English and miss indirect or local-language expressions of risk.
- The model can make mistakes and may be updated by Google without notice. Re-run the scenarios after any model change.
- Ayuda has no memory between sessions, so it cannot follow up. Follow-up depends on the person contacting a professional or helpline.
