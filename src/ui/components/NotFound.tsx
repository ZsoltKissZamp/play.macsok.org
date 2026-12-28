// What cannot be shown: an address that leads nowhere, a table or a location that is gone (or hidden:
// the two are told the same way), a page the server did not give.
import { Link } from 'react-router-dom';
import { useT } from '../../i18n';
import { usePageTitle } from '../lib/hooks';
import { Card, ErrorBox } from './basics';
import { ScanTableButton } from './ScanTable';

/** `why`: one sentence on what is not there. */
export function NotFound({ why }: { why?: string }) {
  const t = useT();
  usePageTitle(t('nf_title'));
  return (
    <Card className="narrow">
      <h1>{t('nf_title')}</h1>
      <p>{why ?? t('nf_page')}</p>
      <div className="row">
        <ScanTableButton />
        <Link className="btn" to="/">
          {t('nf_home')}
        </Link>
      </div>
    </Card>
  );
}

/** A whole page that did not come: not there, or not now (it is asked for again by itself). */
export function PageError({ error, why }: { error: string; why?: string }) {
  if (error === 'err_not_found') return <NotFound why={why} />;
  return <CannotOpen error={error} />;
}

function CannotOpen({ error }: { error: string }) {
  const t = useT();
  usePageTitle(t('err_page_title'));
  return (
    <Card className="narrow">
      <h1>{t('err_page_title')}</h1>
      <ErrorBox error={error} />
      <Link className="btn self-start" to="/">
        {t('nf_home')}
      </Link>
    </Card>
  );
}
