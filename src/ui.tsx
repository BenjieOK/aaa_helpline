/** Small shared UI pieces: icons, the AAA logo, crisis contacts, the Talk / Mood check-in tabs, theme toggle and the Sheet dialog. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BRAND, COMPANION_NAME, CRISIS_LINES, FIND_A_HELPLINE, LEGAL, telHref } from '../shared/brand';

export function Icon({ children }: { children: string }) {
  return <span aria-hidden="true" className="icon">{children}</span>;
}

/**
 * The WhatsApp logo, for WhatsApp links only (a share button, a chat link to a
 * phone number). Drawn in currentColor so it follows the button's text colour.
 */
export function WhatsAppIcon() {
  return (
    <svg className="brand-icon whatsapp-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z" />
    </svg>
  );
}

/** The AnyAdvice "AAA" badge: Urbanist Black on plum, as in the AnyAdvice app. */
export function LogoBadge({ size = 36 }: { size?: number }) {
  return (
    <span className="logo-badge" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.3, letterSpacing: -size * 0.02 }}>
      {BRAND.badge}
    </span>
  );
}

export function LogoLockup({ suffix = 'Helpline' }: { suffix?: string }) {
  return (
    <a className="brand" href="/" aria-label={`${[BRAND.org, suffix].filter(Boolean).join(' ')}, home`}>
      <LogoBadge />
      <span>{BRAND.org}{suffix && <> <span className="brand-light">{suffix}</span></>}</span>
    </a>
  );
}

/** The links every page of anyadvice.org shares: the app, the waitlist, professionals, contact and the policy. */
export const SITE_LINKS = [
  { href: '/', label: 'Mood check-in' },
  { href: '/talk', label: `Talk to ${COMPANION_NAME}` },
  { href: '/waitlist', label: 'Waitlist' },
  { href: '/join-as-a-professional', label: 'For professionals' },
  { href: '/contact', label: 'Contact' },
  { href: '/safeguarding', label: 'Privacy & terms' },
] as const;

/** Footer for the content pages (waitlist, contact, apply): company, site links and the current year. */
export function SiteFooter({ className = '' }: { className?: string }) {
  const here = typeof window === 'undefined' ? '' : window.location.pathname;
  return (
    <footer className={`site-footer site-footer-links ${className}`}>
      <span>© {new Date().getFullYear()} {LEGAL.operator}</span>
      <nav aria-label="Site">
        {SITE_LINKS.map((link) => (
          <a key={link.href} href={link.href} aria-current={here === link.href ? 'page' : undefined}>{link.label}</a>
        ))}
      </nav>
    </footer>
  );
}

/** Ghana crisis lines (from shared/brand.ts) plus findahelpline.com for everywhere else. */
export function CrisisContacts() {
  return (
    <ul className="crisis-list">
      <li><Icon>emergency</Icon><span><strong>In immediate danger?</strong> Call <a href="tel:112">112</a> or go to the nearest hospital now.</span></li>
      {CRISIS_LINES.filter((line) => line.phone !== '112').map((line) => (
        <li key={line.phone}><Icon>call</Icon><span><strong>{line.label}:</strong> <a href={telHref(line.phone)}>{line.phone}</a>{line.note ? ` · ${line.note}` : ''}</span></li>
      ))}
      <li><Icon>public</Icon><span><strong>Outside Ghana:</strong> find a free, confidential line near you at <a href={FIND_A_HELPLINE} target="_blank" rel="noreferrer">findahelpline.com</a>.</span></li>
      <li><Icon>group</Icon><span>If you can, move near someone you trust and tell them plainly that you need help.</span></li>
    </ul>
  );
}

export function useTheme(): [boolean, () => void] {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle('dark', next);
    try { localStorage.setItem('mindful-theme', next ? 'dark' : 'light'); } catch { /* private mode */ }
    setDark(next);
  };
  return [dark, toggle];
}

export function ThemeToggle({ className = 'icon-button' }: { className?: string }) {
  const [dark, toggle] = useTheme();
  return (
    <button className={className} type="button" onClick={toggle} aria-label={`Use ${dark ? 'light' : 'dark'} theme`}>
      <Icon>{dark ? 'light_mode' : 'dark_mode'}</Icon>
    </button>
  );
}

/**
 * A centred dialog with a title row and a close button. Closes on Escape and on
 * a click outside. Later sheets in the DOM stack on top of earlier ones.
 */
export function Sheet({ title, icon, onClose, children, tone, wide }: {
  title: string;
  icon: string;
  onClose: () => void;
  children: ReactNode;
  tone?: 'crisis';
  wide?: boolean;
}) {
  const scrimRef = useRef<HTMLDivElement>(null);
  const titleId = `sheet-${useId().replace(/[^\w-]/g, '')}`;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Only the top-most sheet closes, so Escape on a profile doesn't also close the directory under it.
      const scrims = document.querySelectorAll('.sheet-scrim');
      if (event.key === 'Escape' && scrims[scrims.length - 1] === scrimRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div ref={scrimRef} className="sheet-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className={`sheet ${tone === 'crisis' ? 'sheet-crisis' : ''} ${wide ? 'sheet-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="sheet-header">
          <span className="sheet-icon"><Icon>{icon}</Icon></span>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="glass-button small" onClick={onClose} aria-label="Close"><Icon>close</Icon></button>
        </header>
        {children}
      </section>
    </div>
  );
}


export type AppTab = 'talk' | 'mood';

/** The two home tabs: the mood check-in first, then talking to Ayuda. A dot shows while a session is live. */
export function AppTabs({ tab, onChange, live }: { tab: AppTab; onChange: (tab: AppTab) => void; live?: boolean }) {
  const tabs: { id: AppTab; label: string; short: string; icon: string }[] = [
    { id: 'mood', label: 'Mood check-in', short: 'Check-in', icon: 'sentiment_calm' },
    { id: 'talk', label: `Talk to ${COMPANION_NAME}`, short: 'Talk', icon: 'graphic_eq' },
  ];
  return (
    <nav className="app-tabs" role="tablist" aria-label="Choose a space">
      {tabs.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          className={tab === item.id ? 'is-on' : ''}
          onClick={() => onChange(item.id)}
        >
          <Icon>{item.icon}</Icon>
          <span className="tab-long">{item.label}</span>
          <span className="tab-short" aria-hidden="true">{item.short}</span>
          {item.id === 'talk' && live && <span className="tab-live" aria-label="(session live)" />}
        </button>
      ))}
    </nav>
  );
}
