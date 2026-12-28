// Photos of a location and its tables, a tab of its bar's and admin page: the bar and the admins add, order and remove them, and
// decide whether visitors who are not logged in may see them.
import { useEffect, useRef } from 'react';
import type { LocationView } from '../../../../shared/api';
import { MAX_LOCATION_PHOTOS, MAX_TABLE_PHOTOS } from '../../../../shared/types';
import { ApiError, api } from '../../../api';
import { useT } from '../../../i18n';
import { useAsk } from '../../components/Ask';
import { Card, ErrorBox, Loading, PhotoButton } from '../../components';
import { useAction, usePoll } from '../../lib/hooks';
import { imgUrl, smallImgUrl, toJpeg, toSmallJpeg } from '../../lib/images';

type Res = { location: LocationView; noSmall: string[]; serverNow: number };

export function Photos({ id }: { id: string }) {
  const t = useT();
  const ask = useAsk();
  const res = usePoll(() => api<Res>('GET', `/locations/${encodeURIComponent(id)}/photos`), [id], 60000);
  const act = useAction();
  const base = `/locations/${encodeURIComponent(id)}/photos`;
  // Photos from before small versions were made get theirs now, quietly: if it fails, the lists
  // go on showing the full one, and the next visit tries again.
  const noSmall = res.data?.noSmall;
  const started = useRef(false);
  useEffect(() => {
    if (!noSmall?.length || started.current) return;
    started.current = true;
    void (async () => {
      for (const img of noSmall) {
        const r = await fetch(imgUrl(img));
        if (r.ok) await api('POST', `${base}/${encodeURIComponent(img)}/small`, { data: await toSmallJpeg(await r.blob()) });
      }
    })().catch(() => undefined);
  }, [noSmall, base]);
  const run = (fn: () => Promise<Res>) => act.run(fn).then((r) => r && res.set(r));
  const upload = (f: File, tableId?: string) =>
    run(async () => {
      const [data, small] = await Promise.all([toJpeg(f, 1600), toSmallJpeg(f)]).catch(() => {
        throw new ApiError('err_bad_image', 400);
      });
      return api<Res>('POST', base, { data, small, tableId });
    });
  const remove = (img: string) => 
    ask({
      text: t('photos_remove_confirm'),
      yes: t('photos_remove'),
      danger: true,
      onYes: () => void run(() => api<Res>('DELETE', `${base}/${encodeURIComponent(img)}`)),
    });
  const first = (img: string) => run(() => api<Res>('PATCH', base, { cover: img }));

  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  const loc = res.data.location;
  const grid = (ids: string[], name: string) => (
    <div className="photo-grid">
      {ids.map((img, i) => (
        <figure key={img}>
          <a href={imgUrl(img)} target="_blank" rel="noreferrer">
            <img src={smallImgUrl(img)} alt={name} loading="lazy" />
          </a>
          <figcaption className="row">
            {i === 0 ? (
              <span className="badge badge-ok">{t('photos_cover')}</span>
            ) : (
              <button className="btn btn-sm" disabled={act.busy} onClick={() => first(img)}>
                {t('photos_make_first')}
              </button>
            )}
            <button className="btn btn-sm btn-ghost" disabled={act.busy} onClick={() => remove(img)}>
              {t('photos_remove')}
            </button>
          </figcaption>
        </figure>
      ))}
    </div>
  );

  return (
    <>
      <ErrorBox error={act.error} params={act.params} />

      <Card>
        <label className="check">
          <input name="photosPublic"
            type="checkbox"
            checked={loc.photosPublic}
            disabled={act.busy || !loc.public}
            onChange={(e) => run(() => api<Res>('PATCH', base, { photosPublic: e.target.checked }))}
          />
          {t('photos_public')}
        </label>
        <p className="muted small">{loc.public ? t('photos_public_hint') : t('photos_public_hidden')}</p>
      </Card>

      <Card>
        <div className="row between">
          <h2>{t('photos_place')}</h2>
          {loc.photos.length < MAX_LOCATION_PHOTOS && <PhotoButton label={t('photos_add')} busy={act.busy} onFile={(f) => void upload(f)} />}
        </div>
        {loc.photos.length === 0 ? <p className="muted small">{t('photos_none')}</p> : grid(loc.photos, loc.name)}
        <p className="muted small">{t('photos_limit', { n: MAX_LOCATION_PHOTOS })}</p>
      </Card>

      {loc.tables.map((tb) => {
        const ids = tb.photos ?? [];
        return (
          <Card key={tb.id}>
            <div className="row between">
              <h2>{tb.name}</h2>
              {ids.length < MAX_TABLE_PHOTOS && <PhotoButton label={t('photos_add')} busy={act.busy} onFile={(f) => void upload(f, tb.id)} />}
            </div>
            {ids.length === 0 ? <p className="muted small">{t('photos_none')}</p> : grid(ids, tb.name)}
          </Card>
        );
      })}
      {act.busy && <p className="muted">{t('photos_uploading')}</p>}
    </>
  );
}
