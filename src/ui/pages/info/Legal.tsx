// The legal side of the UI: the terms of use and privacy pages, the first-visit notice, the
// checkboxes that accept them (sign-up, and the gate for accounts that have not yet), and the
// gate itself. The texts are in Hungarian, Romanian and English; the other languages get English.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LOG_RETENTION_DAYS, MIN_AGE, NOTICE_VERSION, OPERATOR, TERMS_VERSION } from '../../../../shared/account/legal';
import { api } from '../../../api';
import { useT, type Lang } from '../../../i18n';
import type { LegalSource, LegalTexts } from '../../../legal/types';
import { BackLink, Card, ErrorBox } from '../../components';
import { useAction, useMe } from '../../lib/hooks';

const SOURCES: Partial<Record<Lang, () => Promise<{ default: LegalSource }>>> = {
  hu: () => import('../../../legal/hu'),
  ro: () => import('../../../legal/ro'),
  en: () => import('../../../legal/en'),
};
const FACTS = { op: OPERATOR, minAge: MIN_AGE, retentionYears: Math.round(LOG_RETENTION_DAYS / 365) };

/** The legal texts in the user's language (English when there is none), once downloaded. */
function useLegal(lang: Lang): { texts: LegalTexts | null; fallback: boolean } {
  const fallback = !SOURCES[lang];
  const [texts, setTexts] = useState<{ lang: Lang; t: LegalTexts } | null>(null);
  useEffect(() => {
    let live = true;
    void (SOURCES[lang] ?? SOURCES.en!)().then((m) => live && setTexts({ lang, t: m.default(FACTS) }));
    return () => {
      live = false;
    };
  }, [lang]);
  return { texts: texts?.lang === lang ? texts.t : null, fallback };
}

/** A text with the operator's unfilled [placeholders] marked, so they are not forgotten. */
function Filled({ s }: { s: string }) {
  const parts = s.split(/(\[[^\]]+\])/);
  return <>{parts.map((x, i) => (i % 2 ? <mark key={i} className="placeholder">{x}</mark> : x))}</>;
}

export function LegalPage({ doc }: { doc: 'terms' | 'privacy' }) {
  const t = useT();
  const { texts, fallback } = useLegal(t.lang);
  // A block, not an arrow's value: whatever scrollTo returns (extensions replace it) must not
  // become the effect's cleanup, which React would call as a function when the page closes.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [doc]);
  const d = texts?.[doc];
  return (
    <div className="stack narrow">
      <BackLink />
      <Card className="legal">
        {fallback && <p className="muted small">{t('legal_lang_note')}</p>}
        {d && (
          <>
            <h1>{d.title}</h1>
            {d.sections.map((s) => (
              <section key={s.h}>
                <h2>{s.h}</h2>
                {s.p?.map((x, i) => (
                  <p key={i}>
                    <Filled s={x} />
                  </p>
                ))}
                {s.ul && (
                  <ul>
                    {s.ul.map((x, i) => (
                      <li key={i}>
                        <Filled s={x} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </>
        )}
      </Card>
    </div>
  );
}

/** Links to the legal pages (footer, profile, notice). */
export function LegalLinks() {
  const t = useT();
  return (
    <>
      <Link to="/terms">{t('legal_terms')}</Link>
      <Link to="/privacy">{t('legal_privacy')}</Link>
    </>
  );
}

// ---------------------------------------------------------------- the first-visit notice

const NOTICE_KEY = 'play_notice';

export function noticeSeen(): boolean {
  try {
    return Number(localStorage.getItem(NOTICE_KEY)) >= NOTICE_VERSION;
  } catch {
    return true; // no storage: do not nag on every page
  }
}

/** Once per browser (and again when it changes): what the app is, what it keeps, where to read more. */
export function FirstVisitNotice() {
  const t = useT();
  const [open, setOpen] = useState(() => !noticeSeen());
  if (!open) return null;
  const close = () => {
    try {
      localStorage.setItem(NOTICE_KEY, String(NOTICE_VERSION));
    } catch {
      /* private mode */
    }
    setOpen(false);
  };
  return (
    <div className="notice no-print" role="dialog" aria-labelledby="notice-title">
      <div className="notice-box">
        <strong id="notice-title">{t('notice_title')}</strong>
        <p>{t('notice_text', { age: MIN_AGE })}</p>
        <div className="row">
          <span className="row notice-links" onClick={close}>
            <LegalLinks />
          </span>
          <button className="btn btn-primary" onClick={close} autoFocus>
            {t('notice_ok')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- accepting

export interface LegalChoice {
  terms: boolean;
  privacy: boolean;
  age: boolean;
}
export const NO_CHOICE: LegalChoice = { terms: false, privacy: false, age: false };
export const allChosen = (c: LegalChoice) => c.terms && c.privacy && c.age;

/** The three boxes to tick: the terms (with the house rules), the privacy notice, the age. */
export function LegalChecks({ value, onChange }: { value: LegalChoice; onChange: (c: LegalChoice) => void }) {
  const t = useT();
  const box = (k: keyof LegalChoice, label: string) => (
    <label className="rule">
      <input type="checkbox" name={`legal_${k}`} checked={value[k]} onChange={(e) => onChange({ ...value, [k]: e.target.checked })} />
      <span>{label}</span>
    </label>
  );
  return (
    <div className="stack legal-checks">
      <p className="row small">
        <span className="muted">{t('terms_read')}</span>
        <LegalLinks />
        <Link to="/rules">{t('rules_title')}</Link>
      </p>
      {box('terms', t('terms_agree'))}
      {box('privacy', t('terms_privacy'))}
      {box('age', t('terms_age', { age: MIN_AGE }))}
    </div>
  );
}

/** For accounts that have not accepted the current terms (Google sign-ups, older accounts). */
export function TermsGate() {
  const t = useT();
  const me = useMe();
  const [c, setC] = useState(NO_CHOICE);
  const act = useAction();
  const user = me?.user;
  if (!user) return null;
  return (
    <Card className="narrow">
      <h1>{t('legal_terms')}</h1>
      {user.termsVersion > 0 && <div className="alert alert-warn">{t('terms_new_version')}</div>}
      <p>{t('terms_gate_text')}</p>
      <LegalChecks value={c} onChange={setC} />
      <ErrorBox error={act.error} />
      <button
        className="btn btn-primary btn-big"
        disabled={!allChosen(c) || act.busy}
        onClick={() => act.run(() => api('POST', '/terms/accept', { version: TERMS_VERSION, ageOk: true }))}
      >
        {t('rules_accept')}
      </button>
    </Card>
  );
}
