/**
 * The Safeguarding Policy and Terms of Use (text in shared/policy.ts):
 *
 *   PolicySheet  a modal, opened from the consent step, the About sheet, the
 *                text chat and the Mood page, so people can read it in place
 *   PolicyPage   the same text at /safeguarding, for links in emails
 *   PolicyLink   a link that opens the modal
 */
import { useRef, useState } from 'react';
import { BRAND } from '../shared/brand';
import { POLICY_FOOTER, POLICY_SECTIONS, POLICY_SUMMARY, POLICY_TITLE, type PolicyBlock } from '../shared/policy';
import { Icon, LogoLockup, Sheet } from './ui';

function Blocks({ blocks }: { blocks: PolicyBlock[] }) {
  return (
    <>
      {blocks.map((block, i) => (typeof block === 'string'
        ? <p key={i}>{block}</p>
        : <ul key={i}>{block.list.map((item) => <li key={item}>{item}</li>)}</ul>))}
    </>
  );
}

/** The policy text: key points, contents and sections. */
function PolicyContent() {
  const bodyRef = useRef<HTMLDivElement>(null);
  const jump = (id: string) => bodyRef.current?.querySelector(`#policy-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="policy" ref={bodyRef}>
      <section className="policy-summary" aria-labelledby="policy-summary-title">
        <h3 id="policy-summary-title"><Icon>verified_user</Icon> The key points</h3>
        <ul>{POLICY_SUMMARY.map((point) => <li key={point}>{point}</li>)}</ul>
      </section>
      <nav className="policy-toc" aria-label="Sections">
        {POLICY_SECTIONS.map((section) => (
          <button key={section.id} type="button" onClick={() => jump(section.id)}>{section.heading.replace(/^\d+\.\s*/, '')}</button>
        ))}
      </nav>
      {/* On phones a single menu replaces the 15 section buttons. */}
      <label className="policy-jump">
        <Icon>toc</Icon>
        <span className="sr-only">Jump to a section</span>
        <select value="" onChange={(event) => { if (event.target.value) jump(event.target.value); }}>
          <option value="">Jump to a section…</option>
          {POLICY_SECTIONS.map((section) => <option key={section.id} value={section.id}>{section.heading}</option>)}
        </select>
      </label>
      {POLICY_SECTIONS.map((section) => (
        <section key={section.id} id={`policy-${section.id}`} className="policy-section">
          <h3>{section.heading}</h3>
          <Blocks blocks={section.blocks} />
        </section>
      ))}
      <p className="policy-footer">{POLICY_FOOTER}</p>
    </div>
  );
}

/** The policy in a modal. */
export function PolicySheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title={POLICY_TITLE} icon="shield_person" onClose={onClose} wide>
      <PolicyContent />
      <div className="sheet-actions policy-actions">
        <button type="button" className="sheet-secondary" onClick={() => window.print()}><Icon>print</Icon> Print or save</button>
        <button type="button" className="call-button" onClick={onClose}>I understand</button>
      </div>
    </Sheet>
  );
}

/**
 * A link that opens the policy modal. It is a real link to /safeguarding (so it
 * wraps inside a sentence like any link, and works with a middle-click), and a
 * normal click opens the modal in place instead.
 */
export function PolicyLink({ children = 'Safeguarding policy & terms' }: { children?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <a
        href="/safeguarding"
        className="policy-link"
        aria-haspopup="dialog"
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
          event.preventDefault();
          // Inside a label, a click would also tick the checkbox.
          event.stopPropagation();
          setOpen(true);
        }}
      >
        {children}
      </a>
      {open && <PolicySheet onClose={() => setOpen(false)} />}
    </>
  );
}

/** /safeguarding: the policy as a page. */
export function PolicyPage() {
  return (
    <div className="policy-page">
      <header className="policy-page-head">
        <LogoLockup />
        <a className="sheet-secondary" href="/" aria-label={`Back to ${BRAND.product}`}><Icon>arrow_back</Icon> Back<span className="hide-small"> to {BRAND.product}</span></a>
      </header>
      <main className="policy-page-main">
        <h1>{POLICY_TITLE}</h1>
        <PolicyContent />
      </main>
    </div>
  );
}
