// The home page's "Tables", for those who work some bars (the admins: every location's): their
// tables, by location, and a new one where they set the location up. Downloaded only by them.
import { Link } from 'react-router-dom';
import type { MyTablesRes } from '../../../../shared/api';
import { api } from '../../../api';
import { useT } from '../../../i18n';
import { Card, ErrorBox, fromHere, HiddenTag, Loading, SportLabel, StateBadge } from '../../components';
import { usePoll } from '../../lib/hooks';
import { AddTableForm } from '../admin/tables';

export function MyTables() {
  const t = useT();
  const res = usePoll(() => api<MyTablesRes>('GET', '/bar'), [], 15000);
  if (res.error && !res.data) return <ErrorBox error={res.error} />;
  if (!res.data) return <Loading />;
  if (!res.data.length) return <p className="muted">{t('home_no_locations')}</p>;
  return (
    <>
      {res.data.map(({ location: l, tables, canEdit, maxTables }) => (
        <Card key={l.id} className="my-tables">
          <h2>
            <Link to={`/l/${encodeURIComponent(l.slug)}?tab=tables`} state={fromHere('/?tab=tables')}>
              {l.name}
            </Link>{' '}
            <HiddenTag isPublic={l.public} />
          </h2>
          {tables.length > 0 && (
            <ul className="list">
              {tables.map((tb) => (
                <li key={tb.id} className="row between">
                  <span>
                    <b>{tb.name}</b> <span className="muted small">
                      <SportLabel sport={tb.sport} />
                    </span>
                  </span>
                  {tb.active ? <StateBadge state={tb.state} /> : <span className="badge">{t('admin_inactive')}</span>}
                </li>
              ))}
            </ul>
          )}
          {canEdit && <AddTableForm locationId={l.id} count={tables.length} max={maxTables} onAdded={() => void res.reload()} />}
        </Card>
      ))}
    </>
  );
}
