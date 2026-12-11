/**
 * The Safeguarding Policy and Terms of Use shown to people using the service.
 *
 * One source for the in-app modal (src/Policy.tsx), the /safeguarding page and
 * the tests. The organisation's internal safeguarding procedures (roles,
 * incident handling, AI change control) are in docs/SAFEGUARDING.md.
 *
 * This is a careful draft, not legal advice. TODO(launch): have it reviewed by
 * a lawyer qualified in Ghana and by a licensed mental-health professional,
 * fill in LEGAL in shared/brand.ts, and update policyVersion when it changes.
 */
import { BRAND, COMPANION_NAME, CRISIS_LINES, FIND_A_HELPLINE, LEGAL, safeguardingContact } from './brand.js';

/** A paragraph, or a bulleted list. */
export type PolicyBlock = string | { list: string[] };
export type PolicySection = { id: string; heading: string; blocks: PolicyBlock[] };

const product = BRAND.product;
const org = LEGAL.operator;
const ai = COMPANION_NAME;
const lines = CRISIS_LINES.map((line) => `${line.label}: ${line.phone}`);

export const POLICY_TITLE = 'Safeguarding Policy and Terms of Use';

/** The key points, in plain language, shown first. */
export const POLICY_SUMMARY: string[] = [
  `${ai} is an AI companion. It is not a counsellor, therapist, psychologist, doctor or emergency service, and it cannot provide treatment or diagnosis.`,
  `In an emergency, call 112 or go to the nearest hospital. ${ai} cannot call, alert or send anyone to help you, and no person watches conversations as they happen.`,
  `The service is for adults (${LEGAL.minimumAge}+). Younger people should only use it with a parent or guardian's permission.`,
  'We do not record your voice or video, and we do not keep your conversations. Your voice and video are processed by Google, and typed messages by NVIDIA or Google, to generate replies. To improve the service we keep a simple record of each session (when, how long, the topic or mood level you chose), linked to your email if you give us one.',
  `Counsellors in the directory are independent professionals whose registration and identity we check before listing them. You can still check a professional's licence before booking.`,
  `You use ${product} at your own discretion. AI can be wrong, and you remain responsible for your decisions. To the extent the law allows, ${org} is not liable for loss or harm arising from use of the service.`,
];

export const POLICY_SECTIONS: PolicySection[] = [
  {
    id: 'about',
    heading: '1. About this policy',
    blocks: [
      `This policy explains how ${product} (the "service"), run by ${org} ("we", "us"), works to keep people safe, what the service can and cannot do, and the terms on which you may use it. It covers the voice and video sessions and text chat with ${ai}, the mood check-in and its insights and reminders (in the app, by email and on WhatsApp), the optional check-in backup, the counsellor directory, and session emails.`,
      'By using the service you confirm that you have read and accepted this policy. If you do not accept it, please do not use the service.',
    ],
  },
  {
    id: 'what-ayuda-is',
    heading: `2. What ${ai} is, and is not`,
    blocks: [
      `${ai} is an artificial intelligence (AI) companion. It can listen, reflect back what you say, share simple, well-established coping ideas such as breathing and grounding exercises, help you think through a problem, and help you find a qualified professional.`,
      {
        list: [
          `${ai} is not a person, and it is not a licensed counsellor, therapist, psychologist, psychiatrist, doctor, nurse or social worker.`,
          `Talking with ${ai} is not counselling, therapy, medical care or treatment, and it does not create a professional–client, therapeutic or medical relationship of any kind.`,
          `${ai} does not diagnose conditions, give medical, medication, legal or financial advice, or replace care from a qualified professional.`,
          `${ai} is not a crisis or emergency service. It is not monitored by people in real time, and it cannot contact emergency services, your family or anyone else for you.`,
          `${ai} can make mistakes. It may misunderstand you, especially with background noise, strong emotion, accents or local languages, and it may say things that are wrong or unhelpful.`,
        ],
      },
      `Professional bodies, including the American Psychological Association (2025), advise that AI chatbots and wellness apps should not be relied on as a substitute for psychological treatment. We designed ${ai} to support you and to connect you with people, not to replace them.`,
    ],
  },
  {
    id: 'emergencies',
    heading: '3. In an emergency',
    blocks: [
      'If you are in danger, may act on thoughts of suicide or self-harm, may harm someone else, or need urgent medical help, stop using the service and contact emergency help now:',
      { list: [...lines, `Outside Ghana: find a local, free and confidential line at ${FIND_A_HELPLINE.replace(/^https?:\/\//, '')}`] },
      `The Urgent help button shows these numbers at any time. The service also watches for certain words, and in the text chat an automated safety check reads each message for signs of risk, and shows these contacts automatically, but these checks can miss things and must never be relied on. ${ai} will encourage you to reach a real person; it cannot do so for you.`,
      'If you are worried about someone else who is in immediate danger, call 112.',
    ],
  },
  {
    id: 'eligibility',
    heading: '4. Who can use the service',
    blocks: [
      `The service is intended for adults aged ${LEGAL.minimumAge} and over. If you are under ${LEGAL.minimumAge}, you may only use it with the permission and awareness of a parent or guardian, who accepts this policy on your behalf and is responsible for your use. If you are under 18 and someone is hurting you, please tell a trusted adult, such as a parent, relative, teacher or school counsellor, or call 112.`,
      'The service is not suitable as the main source of support for anyone in crisis, anyone who needs urgent or ongoing clinical care, or anyone who has been advised by a professional not to use such tools.',
    ],
  },
  {
    id: 'safeguards',
    heading: '5. How we work to keep you safe',
    blocks: [
      'We have built these safeguards into the service. They reduce risk but cannot remove it:',
      {
        list: [
          `${ai} always says it is an AI and never claims to be human or a qualified professional.`,
          `${ai} follows a written practice guide based on recognised guidance, including the World Health Organization's mhGAP and LIVE LIFE suicide-prevention guidance and its "Doing What Matters in Times of Stress" self-help approach, and safe-messaging practice on suicide.`,
          `When you mention suicide, self-harm, harm to others, abuse or a medical emergency, ${ai} is instructed to respond calmly, ask about your safety and direct you to emergency and crisis contacts. In the text chat, such messages receive a fixed safety reply and are not sent to the AI at all.`,
          `${ai} does not provide information about methods of self-harm or suicide, does not diagnose, and does not advise on medication.`,
          'Crisis contacts are one tap away on every screen.',
          `The camera is off unless you turn it on. Facial-expression estimates are made on your device and are a rough cue, not a reading of your feelings or a diagnosis.`,
          'We do not record sessions and do not keep conversations on our servers.',
          'Changes to how the AI behaves are tested against safety scenarios before release, and we review the service regularly and after any serious concern.',
        ],
      },
    ],
  },
  {
    id: 'your-responsibilities',
    heading: '6. Your responsibilities',
    blocks: [
      'When you use the service, you agree to:',
      {
        list: [
          'use it for your own wellbeing, lawfully and respectfully;',
          'seek emergency help when you or someone else is in danger, and seek professional advice for health concerns, rather than relying on the service;',
          'make your own decisions about your health, relationships, work, finances and life, using the service only as one source of support;',
          'not misuse the service, including by trying to make the AI produce harmful content, bypass its safeguards, harass others, impersonate anyone, collect data from the service, overload it, or use it for any unlawful purpose;',
          'give an email address you are entitled to use, and keep your devices and email account secure, especially if others can access them.',
        ],
      },
    ],
  },
  {
    id: 'children-adults-at-risk',
    heading: '7. Concerns about a child or an adult at risk',
    blocks: [
      'Because we do not identify people who use the service or keep their conversations, we usually cannot trace a person or act on a concern raised during a session. If you are worried about a child or an adult who may be at risk of harm:',
      {
        list: [
          'if they are in immediate danger, call 112 or the police on 191;',
          'for abuse or domestic violence in Ghana, contact the Police Domestic Violence and Victim Support Unit (DOVVSU) or the Department of Social Welfare;',
          `to raise a concern about the service itself, ${safeguardingContact()}.`,
        ],
      },
      'Where the law requires it, or where we believe someone is at serious and imminent risk, we may share information we hold with the police, social welfare or health services. In practice we hold very little information (see section 9).',
    ],
  },
  {
    id: 'directory',
    heading: '8. Counsellors and the directory',
    blocks: [
      `The counsellors, therapists and other professionals shown in the service are independent practitioners. They are not employed by ${org}, and ${ai} is not one of them. We list a professional only after checking their registration with the relevant regulator, their identity, an interview and their agreement to our safeguarding policy, and only with their consent. Ratings and reviews come from real clients. While we onboard the first professionals, the directory may be empty.`,
      'A suggestion from the service is not an endorsement or a guarantee of a professional\'s suitability, availability, fees or quality. Before booking, check their qualifications and licence; in Ghana, psychologists and counsellors must be licensed by the Ghana Psychology Council. Any agreement for professional services, including fees, is between you and the professional.',
    ],
  },
  {
    id: 'privacy',
    heading: '9. Your privacy and data',
    blocks: [
      'We collect as little as we can:',
      {
        list: [
          `Voice and video: streamed to Google's Gemini service to generate ${ai}'s replies, under Google's terms. We do not record or store them.`,
          `Typed messages (Type instead): sent to NVIDIA's hosted AI service (Nemotron) to generate ${ai}'s replies, or to Google's Gemini if NVIDIA is unavailable, under their terms. Each message is also checked by NVIDIA's safety model for signs of risk, so crisis contacts can be shown. We do not record or store them.`,
          'Captions and transcript: kept in your browser tab only, and gone when you close it, unless you choose to email them to yourself at the end of a session.',
          'Session email: your address and, if you choose, the transcript are passed to our email provider to send one email. We do not keep the transcript.',
          'Usage records: for each voice session, text chat and mood check-in we record when it started and how long it lasted, and a few fixed details: the topic you picked, how many turns or messages there were, how many counsellors were suggested, whether the camera was used, whether words linked to risk were detected and crisis contacts shown, and, for check-ins, the mood level, the triggers and place you chose and how many feelings you picked. Never what you said or typed, and never your private notes. Each record carries a random number for your device. If you give us your email (to receive a session email or to back up check-ins), we link your records to it, so our team can see how people use the service over time, how often they return and how long sessions last. We use these records to improve and safeguard the service, never to sell or advertise.',
          'Mood check-ins: stored on your device and, from your first check-in, backed up to our database (Supabase) so they are not lost: linked to a private account for your device with no name or email, or to your email if you add one to see them on other devices. Private notes are never uploaded and never leave your device. You can turn backup off at any time with the cloud button on the Mood tab; that deletes the backup and keeps the check-ins on your device. If you ask for an AI summary, your check-ins for that period, without notes, are sent to Google (or NVIDIA if Google is unavailable) to write it and are not stored.',
          'Ratings and reviews: a score and optional comment for a session or check-in, linked to that session and, if you have given it, your email. Please do not include names or contact details in reviews; if you do, we send the comment to NVIDIA to find them and replace them with [name], [phone] and so on before it is stored.',
          'Reminders on your device: your device\'s notification address and chosen schedule, with no mood data.',
          `Reminders by email or WhatsApp (only if you ask for them): your email address or WhatsApp number, the times you chose, and the random number for your device, which we use to count your check-ins for the weekly summary. Never your moods, feelings or notes. We start only after you confirm (a link in an email, or a code we send on WhatsApp), and every message has a link to stop, which deletes your address or number from the list. Emails go through our email provider. WhatsApp messages are sent from a ${org} WhatsApp number through a WhatsApp Web connection we run ourselves, so WhatsApp (Meta) handles them under its own terms; because this is not WhatsApp's official business service, WhatsApp may block that number without warning and messages may stop. Do not use a phone that others can read.`,
          `App waitlist: if you join the waitlist for the ${org} app, we keep the first and last name, email, country and (optional) phone number you give, whether you are looking for support or are a professional, where in the service you joined from, the random number for your device, and any survey answers you choose to give (topics, how and how often you would like to meet, how you would pay and a rough budget or, for professionals, your usual fee and registration status, an age range, how you heard of us, and any note you write). We use them only to tell you about early access and the launch, and to plan the app and its prices. The link in our email removes you at any time.`,
          'Facial-expression estimates: made on your device and never uploaded.',
        ],
      },
      `We handle personal data in line with Ghana's Data Protection Act, 2012 (Act 843). You may ask what we hold about you, ask us to correct or delete it, or withdraw your consent at any time. You can delete your check-ins and your backup account from within the app; deleting your account also removes your email from your usage records, the waitlist and email reminders. To make a request, ${safeguardingContact()}.`,
      'No system is perfectly secure. Do not share details you would not want others to see, especially in emails that other people can read.',
    ],
  },
  {
    id: 'disclaimers',
    heading: '10. Disclaimers',
    blocks: [
      `The service, including everything ${ai} says, the mood insights and the directory, is provided for general wellbeing support and information only, "as is" and "as available". To the fullest extent permitted by law, we make no promises or warranties, express or implied, that the service will be accurate, complete, suitable for your circumstances, uninterrupted, secure or free of errors, or that it will produce any particular result.`,
      'Nothing in the service is medical, psychological, legal or financial advice, and nothing in it should delay or replace seeking help from a qualified professional or emergency service.',
      'Third-party services we rely on or link to, such as Google, email and database providers, crisis lines and independent professionals, are not under our control, and we are not responsible for them.',
    ],
  },
  {
    id: 'liability',
    heading: '11. Limitation of liability',
    blocks: [
      `To the fullest extent permitted by the laws of ${LEGAL.jurisdiction}, ${org}, its directors, staff, volunteers and partners will not be liable for any loss, damage, injury or harm of any kind, whether direct, indirect, incidental, special or consequential, arising from or connected with your use of, or inability to use, the service, including reliance on anything said by ${ai}, decisions you make, delays in seeking help, the acts or omissions of independent professionals or other third parties, or the loss or disclosure of data despite reasonable precautions.`,
      `Where our liability cannot be excluded but can be limited, our total liability to you for all claims is limited to the amount, if any, that you paid us to use the service in the twelve months before the claim, or one hundred Ghana cedis (GH₵100), whichever is greater.`,
      `Nothing in this policy excludes or limits any liability that cannot lawfully be excluded or limited, including liability for death or personal injury caused by negligence, or for fraud, or any rights you have as a consumer that cannot be waived.`,
    ],
  },
  {
    id: 'indemnity',
    heading: '12. Indemnity',
    blocks: [
      `You agree to indemnify ${org} against claims, losses and reasonable costs arising from your misuse of the service or your breach of this policy, to the extent permitted by law.`,
    ],
  },
  {
    id: 'changes',
    heading: '13. Changes, suspension and ending use',
    blocks: [
      'We may change, suspend or stop the service, or any part of it, at any time, for example for safety, maintenance or legal reasons. We may restrict access for anyone who misuses it.',
      'We may update this policy. The version and date are shown below. If we make important changes, we will tell you in the app. Continuing to use the service after a change means you accept the updated policy.',
    ],
  },
  {
    id: 'law',
    heading: '14. Governing law and disputes',
    blocks: [
      `This policy is governed by the laws of ${LEGAL.jurisdiction}. If a dispute arises, please contact us first so we can try to resolve it informally. Disputes that cannot be resolved may be referred to mediation under the Alternative Dispute Resolution Act, 2010 (Act 798), and otherwise to the courts of Ghana.`,
      'If any part of this policy is found to be unenforceable, the rest remains in effect.',
    ],
  },
  {
    id: 'concerns',
    heading: '15. Raising a concern or complaint',
    blocks: [
      `If something the service said worried or upset you, if you are concerned about someone's safety in connection with the service, or if you want to complain, ${safeguardingContact()}. Please do not include more personal detail than necessary.`,
      'We aim to acknowledge safeguarding concerns within two working days and to respond fully within ten working days. Serious concerns are reviewed by our safeguarding lead, and we use what we learn to improve the service.',
      `You may also contact the Data Protection Commission about data matters, or the Ghana Psychology Council about a licensed professional.`,
    ],
  },
];

/** Version line shown at the end. */
export const POLICY_FOOTER = `Version ${LEGAL.policyVersion}, effective ${LEGAL.policyEffective}. ${org}.`;
