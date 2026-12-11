/**
 * /contact: how to reach AnyAdvice, with the details from the earlier
 * anyadvice.org contact page (email, WhatsApp, Accra). The old /careers page
 * redirects here with ?subject=Careers, so it also covers open applications.
 * Crisis lines come first in their own box: this inbox is not watched around
 * the clock.
 */
import { useEffect } from 'react';
import { BRAND, CONTACT, LEGAL, whatsAppHref } from '../shared/brand';
import { CrisisContacts, Icon, LogoLockup, SiteFooter, ThemeToggle, WhatsAppIcon } from './ui';

const mailto = (subject?: string) => `mailto:${CONTACT.email}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;

export function ContactPage() {
  const asked = new URLSearchParams(window.location.search).get('subject')?.slice(0, 80) ?? '';
  const careers = /career|application/i.test(asked);

  useEffect(() => { document.title = `Contact · ${BRAND.org}`; }, []);

  return (
    <div className="contact-page">
      <header className="site-header">
        <LogoLockup suffix="" />
        <ThemeToggle />
      </header>

      <main className="contact-main">
        <h1>{careers ? 'Work with us' : 'Contact us'}</h1>
        <p className="contact-lead">
          {careers
            ? `We're a small team building ${BRAND.org}. There are no open roles listed right now, but we'd love to hear from you: tell us what you do and how you'd like to help.`
            : `Questions, feedback, partnerships or press: we read every message.`}
        </p>

        <aside className="contact-urgent" aria-labelledby="contact-urgent-title">
          <h2 id="contact-urgent-title"><Icon>support</Icon> Need help right now?</h2>
          <p>This inbox isn't watched around the clock. If you or someone else may not be safe, contact one of these now.</p>
          <CrisisContacts />
        </aside>

        <div className="contact-cards">
          <a className="contact-card" href={mailto(careers ? 'Open application' : asked || undefined)}>
            <span className="contact-card-icon"><Icon>mail</Icon></span>
            <span><strong>Email</strong><small>{CONTACT.email.split('@')[0]}<wbr />@{CONTACT.email.split('@')[1]}</small></span>
            <Icon>arrow_forward</Icon>
          </a>
          <a className="contact-card is-whatsapp" href={whatsAppHref(CONTACT.whatsApp)} target="_blank" rel="noreferrer">
            <span className="contact-card-icon"><WhatsAppIcon /></span>
            <span><strong>WhatsApp</strong><small>{CONTACT.whatsApp}</small></span>
            <Icon>open_in_new</Icon>
          </a>
          <div className="contact-card is-static">
            <span className="contact-card-icon"><Icon>location_on</Icon></span>
            <span><strong>Office</strong><small>{LEGAL.operator}, {CONTACT.office}</small></span>
          </div>
        </div>

        <h2 className="contact-subhead">Looking for something specific?</h2>
        <ul className="contact-topics">
          <li><Icon>work</Icon><span><strong>Counsellors, therapists and psychologists.</strong> <a href="/join-as-a-professional">Apply to offer sessions on {BRAND.org}</a>.</span></li>
          <li><Icon>rocket_launch</Icon><span><strong>The {BRAND.org} app.</strong> <a href="/waitlist">Join the waitlist</a> for early access, or take the survey.</span></li>
          <li><Icon>shield_person</Icon><span><strong>Your data or a safeguarding concern.</strong> Email us with "Data request" or "Safeguarding" in the subject. Our <a href="/safeguarding">safeguarding policy and terms</a> explain how we handle both.</span></li>
          <li><Icon>badge</Icon><span><strong>Careers.</strong> <a href={mailto('Open application')}>Send an open application</a> with a short note about you.</span></li>
        </ul>
      </main>

      <SiteFooter />
    </div>
  );
}
