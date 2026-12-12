// What is on at the location: its local admin switches it (shared/location/features.ts).
import { FEATURES, type Feature, type Features } from '../../../../shared/location/features';
import { useT } from '../../../i18n';
import { Card } from '../../components';

export function FeaturesCard({ features, busy, onChange }: { features: Features; busy: boolean; onChange: (f: Partial<Record<Feature, boolean>>) => void }) {
  const t = useT();
  return (
    <Card>
      <h2>{t('feat_title')}</h2>
      <p className="muted small">{t('feat_text')}</p>
      <ul className="list">
        {FEATURES.map((f) => (
          <li key={f}>
            <label className="check">
              <input name={`feat_${f}`} type="checkbox" checked={features[f]} disabled={busy} onChange={(e) => onChange({ [f]: e.target.checked })} />
              <b>{t(`feat_${f}`)}</b>
            </label>
            <p className="muted small">{t(`feat_${f}_text`)}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
