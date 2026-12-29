// A photo of the damage, picked on the phone: for the fault report, and for one found at booking.
import { ApiError } from '../../../api';
import { useT } from '../../../i18n';
import { ErrorBox, PhotoButton } from '../../components';
import { useAction } from '../../lib/hooks';
import { toJpeg } from '../../lib/images';
import { Icon } from '../../components/Icon';

/** `photo`: base64 JPEG. */
export function FaultPhoto({ photo, busy, onChange }: { photo: string | null; busy: boolean; onChange: (photo: string | null) => void }) {
  const t = useT();
  const act = useAction();
  const pick = (f: File) =>
    void act.run(async () =>
      onChange(
        await toJpeg(f, 1600).catch(() => {
          throw new ApiError('err_bad_image', 400);
        }),
      ),
    );
  return (
    <>
      {photo ? (
        <div className="fb-thumb">
          <img src={`data:image/jpeg;base64,${photo}`} alt="" />
          <button type="button" className="fb-thumb-x" aria-label={t('fb_remove_image')} title={t('fb_remove_image')} onClick={() => onChange(null)}>
            <Icon name="close" />
          </button>
        </div>
      ) : (
        <PhotoButton className="btn btn-sm self-start" label={t('fb_add_image')} busy={busy || act.busy} onFile={pick} />
      )}
      <ErrorBox error={act.error} />
    </>
  );
}
