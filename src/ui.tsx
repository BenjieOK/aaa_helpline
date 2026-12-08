/** Small shared UI pieces: icons, the AAA logo, crisis contacts, the Talk / Mood check-in tabs, theme toggle and the Sheet dialog. */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { BRAND, COMPANION_NAME, CRISIS_LINES, FIND_A_HELPLINE, telHref } from '../shared/brand';

export function Icon({ children }: { children: string }) {
  return <span aria-hidden="true" className="icon">{children}</span>;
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
    <a className="brand" href="/" aria-label={`${BRAND.org} ${suffix}, home`}>
      <LogoBadge />
      <span>{BRAND.org} <span className="brand-light">{suffix}</span></span>
    </a>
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
