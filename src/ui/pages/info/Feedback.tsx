// Feedback: a logged-in user writes what is wrong or what they would like, with screenshots if
// they want; the admins read it on their own page.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AdminFeedbackView } from '../../../../shared/api';
import { OPERATOR } from '../../../../shared/account/legal';
import { FEEDBACK_KINDS, MAX_FEEDBACK_IMAGES, MAX_FEEDBACK_TEXT, type FeedbackKind } from '../../../../shared/types';
import { ApiError, api } from '../../../api';
import { useT, type Key } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Avatar, BackLink, Card, ErrorBox, Gallery, Loading, PhotoButton } from '../../components';
import { pageOf, Pager, usePaging } from '../../components/Pager';
import { fmtDateTime } from '../../lib/format';
import { type Poll, useAction, useMe, usePageTitle } from '../../lib/hooks';
import { toJpeg } from '../../lib/images';
import { Icon } from '../../components/Icon';

const kindKey = (k: FeedbackKind): Key => `fb_kind_${k}` as Key;

/** The browser and the screen, in one short line (to reproduce a bug). */
const deviceLine = () =>
  `${navigator.userAgent} · ${screen.width}×${screen.height} @${window.devicePixelRatio || 1}x · ${window.innerWidth}×${window.innerHeight}`.slice(0, 300);

export function FeedbackPage() {
  const t = useT();
  const me = useMe();
  const [params] = useSearchParams();
  const from = params.get('from') ?? undefined;
  usePageTitle(t('fb_title'));
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (!me?.user)
    return (
      <Card className="narrow">
        <h1>{t('fb_title')}</h1>
        <p>{t('fb_login', { email: OPERATOR.email })}</p>
        <Link className="btn btn-primary" to={`/login?next=${encodeURIComponent('/feedback')}`}>
          {t('nav_login')}
        </Link>
      </Card>
    );

  if (sent)
    return (
      <Card className="narrow">
        <h1>{t('fb_title')}</h1>
        <div className="alert alert-ok">{t('fb_thanks')}</div>
        <div className="row">
          {from && <BackLink to={from} />}
          <button
            className="btn"
            onClick={() => {
              setText('');
              setImages([]);
              setSent(false);
            }}
          >
            {t('fb_another')}
          </button>
        </div>
      </Card>
    );

  const addImage = (f: File) =>
    void act.run(async () => {
      const data = await toJpeg(f, 1600).catch(() => {
        throw new ApiError('err_bad_image', 400);
      });
      setImages((x) => [...x, data].slice(0, MAX_FEEDBACK_IMAGES));
    }).then(() => undefined);

  const send = () =>
    void act
      .run(() => api('POST', '/feedback', { kind, text, images, page: from, device: deviceLine() }))
      .then((r) => r && setSent(true));

  const len = text.trim().length;
  return (
    <div className="stack narrow">
      {from && <BackLink to={from} />}
      <h1>{t('fb_title')}</h1>
      <p className="muted">{t('fb_intro')}</p>
      <Card>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <fieldset className="fb-kinds">
            <legend>{t('fb_kind')}</legend>
            <div className="chips">
              {FEEDBACK_KINDS.map((k) => (
                <button key={k} type="button" className={`chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {t(kindKey(k))}
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            {t('fb_text')}
            <textarea autoComplete="off"
              name="feedback"
              rows={6}
              maxLength={MAX_FEEDBACK_TEXT}
              placeholder={t('fb_text_ph')}
              value={text}
              onChange={(e) => setText(e.target.value)}
              required
            />
            <span className="muted small fb-count">
              {len}/{MAX_FEEDBACK_TEXT}
            </span>
          </label>
          <div className="stack fb-images">
            <span className="fb-images-label">{t('fb_images', { n: images.length, max: MAX_FEEDBACK_IMAGES })}</span>
            {images.length > 0 && (
              <div className="fb-thumbs">
                {images.map((data, i) => (
                  <div key={i} className="fb-thumb">
                    <img src={`data:image/jpeg;base64,${data}`} alt="" />
                    <button type="button" className="fb-thumb-x" aria-label={t('fb_remove_image')} title={t('fb_remove_image')} onClick={() => setImages((x) => x.filter((_, j) => j !== i))}>
                      <Icon name="close" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {images.length < MAX_FEEDBACK_IMAGES && <PhotoButton className="btn btn-sm self-start" label={t('fb_add_image')} busy={act.busy} onFile={addImage} />}
          </div>
          <ErrorBox error={act.error} params={act.params} />
          <button className="btn btn-primary btn-big" type="submit" disabled={act.busy || len < 3}>
            {t('fb_send')}
          </button>
          <p className="muted small">{t('fb_privacy')}</p>
        </form>
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------ the admins' tab

/** `list`: the admins' page has it already, for the tab's count. */
export function AdminFeedback({ list }: { list: Poll<AdminFeedbackView[]> }) {
  const t = useT();
  const ask = useAsk();
  const [showDone, setShowDone] = useState(false);
  const paging = usePaging();
  const act = useAction();
  const all = list.data;
  const open = all?.filter((f) => !f.doneAt).length ?? 0;
  const shown = all?.filter((f) => showDone || !f.doneAt);
  const change = (fn: () => Promise<unknown>) => void act.run(fn).then((r) => r && list.reload());
  return (
    <>
      <div className="row between">
        <h2>
          {t('admin_feedback')} {open > 0 && <span className="badge badge-warn">{t('admin_feedback_new', { n: open })}</span>}
        </h2>
        <label className="check-row">
          <input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
          {t('admin_feedback_show_done')}
        </label>
      </div>
      <ErrorBox error={list.error ?? act.error} />
      {!shown ? (
        <Loading />
      ) : shown.length === 0 ? (
        <p className="muted">{t('admin_feedback_none')}</p>
      ) : (
        pageOf(shown, paging).map((f) => (
          <Card key={f.id} className={f.doneAt ? 'fb-card fb-done' : 'fb-card'}>
            <div className="fb-head">
              {f.user ? <Avatar id={f.user.avatarId} name={f.user.name} size={32} /> : <Avatar name="?" size={32} />}
              <div className="fb-who">
                <b>{f.user?.name ?? t('admin_feedback_deleted_user')}</b>
                <span className="muted small">
                  {fmtDateTime(t, f.createdAt)}
                  {f.page && ` · ${f.page}`}
                </span>
              </div>
              <span className={`badge ${f.kind === 'bug' ? 'badge-busy' : f.kind === 'idea' ? 'badge-free' : ''}`}>{t(kindKey(f.kind))}</span>
            </div>
            <p className="pre fb-text">{f.text}</p>
            {f.imageIds.length > 0 && <Gallery ids={f.imageIds} alt={t('admin_feedback')} small noSmall />}
            {f.device && <p className="muted break">{f.device}</p>}
            <div className="row">
              {f.doneAt ? (
                <button className="btn btn-sm" disabled={act.busy} onClick={() => change(() => api('PATCH', `/admin/feedback/${f.id}`, { done: false }))}>
                  {t('admin_feedback_reopen')}
                </button>
              ) : (
                <button className="btn btn-sm btn-primary" disabled={act.busy} onClick={() => change(() => api('PATCH', `/admin/feedback/${f.id}`, { done: true }))}>
                  <Icon name="check" /> {t('admin_feedback_done')}
                </button>
              )}
              {f.user && (
                <a className="btn btn-sm btn-ghost" href={`mailto:${f.user.email}?subject=${encodeURIComponent('MACSOK Play – ' + t('admin_feedback'))}`}>
                  {t('admin_feedback_reply')}
                </a>
              )}
              <button
                className="btn btn-sm btn-danger-text"
                disabled={act.busy}
                onClick={() =>
                  ask({
                    text: t('admin_feedback_delete_confirm'),
                    yes: t('admin_feedback_delete'),
                    danger: true,
                    onYes: () => void change(() => api('DELETE', `/admin/feedback/${f.id}`)),
                  })
                }
              >
                {t('admin_feedback_delete')}
              </button>
            </div>
          </Card>
        ))
      )}
      <Pager paging={paging} total={shown?.length ?? 0} />
    </>
  );
}
