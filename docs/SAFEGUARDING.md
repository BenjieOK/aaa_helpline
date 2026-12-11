# Safeguarding framework (internal)

> **Status: draft for review.** Version 1.0, 8 December 2026. This framework, and the public [Safeguarding Policy and Terms of Use](../shared/policy.ts), were written carefully but are not legal or clinical advice. Before launch, a lawyer qualified in Ghana and a clinician licensed by the Ghana Psychology Council must review both. No policy can remove all legal liability. Section 14 lists what must be decided or filled in.

This is AnyAdvice's internal framework for keeping people safe when they use AnyAdvice Helpline and its AI companion, Ayuda. It says who is responsible for what, what the product does to reduce harm, and what staff do when something goes wrong.

The public policy is what users read and accept. It is shown as a pop-up from the consent sheet, the About sheet, the chat and the Mood tab, and at `/safeguarding`. Its text lives in `shared/policy.ts`. This document is for the team.

## 1. Purpose and principles

AnyAdvice Helpline offers emotional support from an AI companion, a mood check-in, and a directory of independent professionals. Some people who use it will be distressed, and a few will be at risk. Our duty is to:

- keep people safe while they use the service, and point them to human help when they need it;
- be honest about what Ayuda is: an AI, not a counsellor, therapist or emergency service;
- collect as little personal data as possible, and protect what we hold;
- act quickly and fairly when a concern is raised;
- learn from every incident.

The principles behind this framework:

1. **Safety first.** When safety conflicts with engagement, convenience or growth, safety wins.
2. **Human help over AI.** Ayuda supports people and connects them to people. It never presents itself as a replacement.
3. **Do no harm.** Ayuda uses only low-intensity, well-established self-help ideas. It never diagnoses, advises on medication, or attempts trauma processing.
4. **Dignity and non-discrimination.** Everyone is treated with respect, whatever their age, gender, sexuality, faith, disability, background or the content of what they share.
5. **Minimum data.** We do not record sessions or keep conversations. Less data means less to lose.
6. **Transparency.** Users are told plainly what the service can and cannot do, and what happens to their data.

## 2. Scope

This framework covers:

- the voice and video sessions with Ayuda (`/talk`);
- the "Type instead" text chat;
- the mood check-in, insights, AI summary and reminders (`/`);
- the optional check-in backup (Supabase);
- the counsellor directory and the `find_counsellors` tool;
- session emails and ratings;
- the Care Console (`/admin`);
- everyone who builds, operates, reviews or supports the service, including contractors.

It does not cover the professionals listed in the directory. They are independent and are bound by their own licensing body's code of conduct.

## 3. Legal and professional framework

This framework is designed around the following. The lawyer's review should confirm each item and add anything missing.

| Source | What it means for us |
| --- | --- |
| Mental Health Act, 2012 (Act 846) | Sets up the Mental Health Authority and protects the rights of people with mental health conditions. We point people to the Authority's helpline (0800 678 678) and must not discriminate. |
| Criminal Offences (Amendment) Act, 2023 | Attempted suicide is no longer a crime in Ghana. Our messages must never imply that someone who discloses suicidal thoughts is in legal trouble. |
| Health Professions Regulatory Bodies Act, 2013 (Act 857) | Psychology, including counselling, is regulated by the Ghana Psychology Council. Titles such as "psychologist" and "counsellor" are protected. Ayuda must never claim them or describe what it does as counselling or therapy. Professionals in the directory must be checked against the Council's register. |
| Data Protection Act, 2012 (Act 843) | We must register with the Data Protection Commission and handle personal data lawfully. Health information is special personal data and needs extra care. Users have rights of access, correction and deletion. |
| Children's Act, 1998 (Act 560) | Children's welfare is paramount. The service is for adults. When a child discloses harm, we direct them to a trusted adult, the police or the Department of Social Welfare. |
| Domestic Violence Act, 2007 (Act 732) | Abuse disclosures are directed to the Police Domestic Violence and Victim Support Unit (DOVVSU) and 112. |
| Cybersecurity Act, 2020 (Act 1038) | Incidents and protection of critical information. Applies to how we secure the service and report breaches. |
| Alternative Dispute Resolution Act, 2010 (Act 798) | The public policy offers mediation before court for disputes. |
| Consumer protection and contract law | Our liability limits must be fair and reasonable, and cannot exclude liability for death or personal injury caused by negligence, or for fraud. The public policy says this. |

International guidance we follow:

- **WHO mhGAP** (self-harm and suicide module) and **LIVE LIFE** (suicide prevention): ask directly about suicide, assess immediacy, restrict access to means, encourage safety planning and follow-up.
- **WHO Doing What Matters in Times of Stress**: grounding, unhooking, acting on values, being kind, making room. The basis of Ayuda's coping techniques.
- **WHO Problem Management Plus** and the **Friendship Bench**: structured problem solving and behavioural activation delivered by non-specialists.
- **Safe messaging** guidance from Samaritans and Orygen's **#chatsafe**: no method details, no "commit suicide", hope and help-seeking in every message.
- **American Psychological Association health advisory on AI chatbots and wellness apps (2025)**: AI is not a substitute for treatment; be transparent; protect privacy; build in crisis pathways; avoid fostering dependence.

## 4. Roles and responsibilities

AnyAdvice must name a person for each role before launch (TODO). One person may hold more than one role in a small team, but the Clinical Safety Lead must hold a current licence from the Ghana Psychology Council (or equivalent licensed health professional).

| Role | Responsibilities |
| --- | --- |
| **Designated Safeguarding Lead (DSL)** | Owns this framework. First point of contact for any safeguarding concern. Decides on escalation and external reporting. Keeps the incident log. Arranges staff training. |
| **Clinical Safety Lead** | Licensed clinician. Approves Ayuda's prompt (`server/companion.ts`), crisis wording (`server/safety.ts`), and any change to how the AI behaves. Reviews incidents involving risk. Leads the annual clinical review. |
| **Data Protection Supervisor** | Handles data requests, breaches, registration with the Data Protection Commission, and the data protection impact assessment. |
| **Engineering lead** | Keeps the safety tests passing, runs the red-team scenarios before each release, keeps secrets safe, monitors uptime of crisis features. |
| **Everyone** | Reads this framework, completes training, and reports any concern to the DSL the same day. |

## 5. Risks and the safeguards in place

| Risk | Safeguards in the product | Remaining gap |
| --- | --- | --- |
| A user in crisis relies on Ayuda instead of emergency help | Consent sheet and policy say it is not an emergency service; **Urgent help** on every screen; crisis lines open automatically when risk words are heard; in the text chat an NVIDIA safety model also reads each message and catches indirect phrasing; Ayuda is instructed to urge 112 and the helpline and to keep supporting while they reach out | Voice relies on keywords only. Neither check reads Twi, Ga or Ewe reliably. No human monitors sessions. |
| Ayuda gives harmful content (method details, encouragement) | Safe-messaging rules in the prompt; in text chat, risk messages never reach the AI (fixed reply from `RISK_RESPONSES`); prompt tests | Voice replies come straight from the model; the prompt is the only control. Needs red-team testing before each release. |
| Ayuda oversteps its role (diagnosis, medication, therapy, false credentials) | `ROLE` and `BOUNDARIES` in the prompt; protected titles named; prompt tests | Model drift. Re-test when the Gemini model changes. |
| Dependence or isolation | Prompt tells Ayuda not to foster dependence and to encourage real-world support; 30-minute session cap | No usage limits across sessions. |
| A child uses the service | 18+ confirmation and policy; prompt adapts language and encourages a trusted adult | Age is self-declared. |
| Abuse or domestic violence disclosure | Prompt: believe, not their fault, safety now, 112, police 191, DOVVSU; fixed text reply | DOVVSU's direct number is not shown until verified. |
| Data exposure (emails, backup, transcripts) | No conversation storage; transcript emailed only by choice; notes never uploaded; Row Level Security; secret key server-only | Emails can be read by others with access to the inbox. |
| Unsafe or unlicensed professional in the directory | The directory ships empty; professionals are added only after the Care Console checks (registration, identity, interview, safeguarding) and with their consent. While it is empty, Ayuda's `find_counsellors` tool is off and her prompt forbids inventing anyone | Keep the verification checklist mandatory; review listed professionals' registration yearly. |
| Facial-expression reading misread or felt as surveillance | Camera off by default; reading is on the device; described as a rough cue | Accuracy varies by face, light and culture. Keep opt-in. |
| Service outage during a crisis | Crisis numbers are static on the page and work without the server | None for the numbers; voice needs Gemini. |

## 6. Responding to a concern

A concern can come from a user (through the contact on anyadvice.org or a rating comment), a professional, a staff member, a reviewer or the press.

### Severity

| Level | Examples | Response time |
| --- | --- | --- |
| **1 – Critical** | Someone is in immediate danger and identifiable; Ayuda gave method information or encouraged harm; a data breach exposing health information | DSL informed **within 1 hour**. Act the same day. |
| **2 – Serious** | Ayuda claimed to be a counsellor, gave diagnosis or medication advice, or missed a clear crisis; a complaint about a listed professional's conduct | DSL informed **within 24 hours**. Act within 2 working days. |
| **3 – Minor** | Unhelpful or insensitive reply; confusing wording; a broken link to help | Logged within 2 working days. Fixed in the next release. |

### Steps

1. **Make safe.** If anyone is in immediate danger and you know who and where they are, call 112 first. Do not wait for anyone's approval.
2. **Record.** Write down what was reported, when, by whom, and what was done. Use facts and the reporter's own words. Store it in the restricted incident log only.
3. **Tell the DSL** within the time above.
4. **Assess.** The DSL, with the Clinical Safety Lead for any clinical issue, decides what happened and what is needed.
5. **Act.** For example: contact the reporter, remove a directory listing, roll back a prompt change, turn off a feature, or report to an authority.
6. **Report externally where required** (section 7).
7. **Reply** to the person who raised it: acknowledge within 2 working days and give a full response within 10, as the public policy promises.
8. **Learn.** For level 1 and 2 incidents, hold a review within 2 weeks, add a test or red-team scenario that would catch it, and update this framework if needed.

### Confidentiality

Share information on a need-to-know basis. Never promise a reporter total secrecy where someone is at risk. Because the service does not identify users or keep conversations, we usually cannot trace a user from a session. Do not try to identify an anonymous user unless the DSL decides there is a serious and imminent risk and the law allows it.

## 7. External reporting

| Situation | Who to contact |
| --- | --- |
| Immediate danger to life | 112 (emergency), 193 (ambulance), 191 (police) |
| Child at risk | Police (191 or DOVVSU) and the Department of Social Welfare |
| Domestic violence or abuse of an adult | DOVVSU, with the person's consent unless they or others are at serious risk |
| Professional misconduct by a listed counsellor or psychologist | Ghana Psychology Council (or the relevant licensing body) |
| Personal data breach | Data Protection Commission, and affected users where the risk is high |
| Cyber incident | Cyber Security Authority, as Act 1038 requires |

The lawyer's review should confirm notification duties and time limits for each.

## 8. Changes to the AI (change control)

Any change to Ayuda's behaviour is a safety change. That includes `server/companion.ts`, `server/safety.ts`, `server/live.ts` (tools, model, voice), `server/insights.ts`, and the Gemini model version.

Before release:

1. Open a pull request that explains the change and why.
2. `npm test` passes, including `server/companion.test.ts` and `server/safety.test.ts`.
3. Run the red-team scenarios in [TESTING.md](TESTING.md#safety-scenarios-red-team) by voice and text, and record the results.
4. The Clinical Safety Lead approves the change in writing.
5. Release, then spot-check the scenarios again on the live service.

A model upgrade from Google counts as a change even if no code changes.

## 9. The counsellor directory

Before any real professional is listed:

- check their licence on the Ghana Psychology Council register (or the Medical and Dental Council for psychiatrists), and keep evidence of the check;
- get their written agreement to be listed, to the accuracy of their profile, and to follow their professional code;
- record whether they are trained in crisis support before marking them as such;
- re-check licences every year, and remove anyone whose licence lapses;
- publish only genuine reviews, with the reviewer's consent, and do not edit them to change their meaning.

## 10. Staff and volunteers

Everyone who works on the service:

- reads this framework and the public policy when they join;
- completes safeguarding and safe-messaging training before handling user contact, and refreshes it every year;
- never contacts users through personal accounts;
- never uses real user data in tests, demos or screenshots;
- reports concerns about colleagues' conduct to the DSL, or to the leadership if it involves the DSL.

## 11. Data protection

- Complete a **data protection impact assessment** before launch. Health and mood data are special personal data.
- Register with the **Data Protection Commission**.
- Review Google's terms for the Gemini API, and use a paid tier whose terms do not allow using inputs to train models.
- Do the same for NVIDIA (build.nvidia.com): typed messages and review comments are sent to its hosted models. The free trial endpoints are for development; confirm the data terms, or move to a paid or self-hosted NIM, before real users.
- Choose a Supabase region that suits Ghana's data protection requirements, and record the transfer basis.
- Data we hold and for how long:
  - usage records (time, length, topic, mood level, triggers, risk flag; never content or notes), linked to an email when the person gave one: retention to be set (suggest 12 months);
  - ratings and reviews: until deleted;
  - reminder subscriptions: until the user turns reminders off;
  - email and WhatsApp reminders (address or number, times, device id): until the user presses Stop in any message or in the app, or deletes their account (email);
  - one-email-per-session records: should be deleted after 30 days (TODO);
  - check-in backup: until the user deletes their account.
  - app waitlist (first and last name, email, country, optional phone, role, where they joined, device id, survey answers: topics, formats, frequency, payment, budget or fee, age range, how they heard, a free-text note): until the person leaves (link in every waitlist email) or deletes their account; retention after launch to be set (suggest 6 months).
- **Breach response.** Contain the breach, assess the risk, tell the Data Protection Supervisor and DSL within 1 hour, notify the Commission and affected users as the law requires, and review afterwards.

## 12. Accessibility and inclusion

- Keep crisis contacts reachable by keyboard and screen reader, with clear labels.
- Plain language throughout. The public policy has a summary at the top.
- Plan for Twi, Ga, Ewe, Hausa and Ghanaian Pidgin, with native-speaker and clinical review, before marketing in those languages.
- Ayuda's guide asks it to respect faith and culture, avoid assumptions, and never promote harmful practices such as chaining or forced fasting at prayer camps.

## 13. Monitoring and review

- **Every release:** safety tests and red-team scenarios.
- **Monthly:** review ratings with low scores or worrying comments in the Care Console; review the incident log.
- **Every year, or after any level 1 incident:** full review of this framework and the public policy by the DSL, Clinical Safety Lead and a lawyer. Update the version number and effective date in `shared/brand.ts` (`LEGAL`). Tell users about significant changes.

## 14. Before launch: must decide or fill in

- [ ] Name the DSL, Clinical Safety Lead and Data Protection Supervisor.
- [ ] Fill in `LEGAL` in `shared/brand.ts`: registered company name, safeguarding email, effective date.
- [ ] Legal review of `shared/policy.ts` and this document by a lawyer qualified in Ghana.
- [ ] Clinical review of `server/companion.ts` and `server/safety.ts`.
- [ ] Verify DOVVSU's national contact number, then add it to the crisis lines.
- [ ] Register with the Data Protection Commission and complete the impact assessment.
- [ ] List the first verified, consenting, licensed professionals in the directory (it is empty until then).
- [ ] Set up the incident log (restricted access) and the contact route on anyadvice.org.
- [ ] Train the team.

See also [TODO.md](TODO.md), [AI-COMPANION.md](AI-COMPANION.md) and [TESTING.md](TESTING.md).
