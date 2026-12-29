// The app's own question before something that cannot be taken back at a tap, in the place of the
// browser's confirm(), prompt() and alert(): its button says what it does ("Delete the event").
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { useT } from '../../i18n';
import { Dialog } from './Dialog';
import { Button } from './controls';

interface Question {
  /** "Do you delete it? It can be brought back.": up to its question mark it is the heading. */
  text: string;
  /** What the button does. */
  yes: string;
  /** The other button, where "Cancel" could be taken for the action itself; else "Cancel". */
  no?: string;
  /** Something is lost by it: a red button, and it starts on the other one. */
  danger?: boolean;
  onYes: () => void;
}
/** A question with a written answer: `text` is the field's label, and it cannot be left empty. */
interface Written extends Omit<Question, 'onYes'> {
  field: { min?: number; max: number; tooShort?: string };
  onYes: (answer: string) => void;
}
/** Only something to say. */
interface Notice {
  text: string;
}
type Asked = Question | Written | Notice;

const AskContext = createContext<(q: Asked) => void>(() => undefined);
/** Asks; `onYes` runs only if the answer is yes. */
export const useAsk = () => useContext(AskContext);

/** Around the pages: one question at a time, over whatever is open. */
export function AskProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<{ q: Asked; n: number } | null>(null);
  const n = useRef(0);
  const ask = useCallback((q: Asked) => setAsked({ q, n: ++n.current }), []);
  // Another page (the browser's Back): what it was about is not there any more.
  const { pathname, search } = useLocation();
  useEffect(() => setAsked((a) => (a && 'yes' in a.q ? null : a)), [pathname, search]);
  return (
    <AskContext.Provider value={ask}>
      {children}
      {asked && <AskDialog key={asked.n} q={asked.q} onClose={() => setAsked(null)} />}
    </AskContext.Provider>
  );
}

function AskDialog({ q, onClose }: { q: Asked; onClose: () => void }) {
  const t = useT();
  const [answer, setAnswer] = useState('');
  const [short, setShort] = useState(false);
  if (!('yes' in q))
    return (
      <Dialog role="alertdialog" className="modal card ask" title={q.text} onClose={onClose}>
        <Button type="button" kind="primary" className="self-start" onClick={onClose}>
          {t('notice_ok')}
        </Button>
      </Dialog>
    );
  const field = 'field' in q ? q.field : null;
  const yes = () => {
    const text = answer.trim();
    if (field && text.length < (field.min ?? 1)) return setShort(true);
    onClose();
    q.onYes(text);
  };
  const end = q.text.indexOf('? ') + 1;
  const [title, more] = field ? [q.yes, ''] : end ? [q.text.slice(0, end), q.text.slice(end + 1)] : [q.text, ''];
  return (
    <Dialog role="alertdialog" className="modal card ask" title={title} text={more || undefined} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          yes();
        }}
      >
        {field && (
          <label>
            {q.text}
            <textarea
              name="answer"
              autoComplete="off"
              rows={3}
              maxLength={field.max}
              value={answer}
              data-autofocus
              onChange={(e) => (setAnswer(e.target.value), setShort(false))}
            />
          </label>
        )}
        {short && field?.tooShort && (
          <p className="alert alert-danger" role="alert">
            {field.tooShort}
          </p>
        )}
        <div className="row">
          <Button kind={q.danger ? 'destroy' : 'primary'} className="ask-yes" disabled={!!field && !answer.trim()}>
            {q.yes}
          </Button>
          <Button type="button" kind="ghost" data-autofocus={(q.danger && !field) || undefined} onClick={onClose}>
            {q.no ?? t('cancel')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
