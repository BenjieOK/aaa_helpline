/** Small shared UI pieces: icons, the AAA logo, theme toggle and the Sheet dialog. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BRAND } from '../shared/brand';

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
      <section className={`sheet ${tone === 'crisis' ? 'sheet-crisis' : ''} ${wide ? 'sheet-wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <header className="sheet-header">
          <span className="sheet-icon"><Icon>{icon}</Icon></span>
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="glass-button small" onClick={onClose} aria-label="Close"><Icon>close</Icon></button>
        </header>
        {children}
      </section>
    </div>
  );
}

