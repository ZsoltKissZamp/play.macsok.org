// What is on at the location, and which of its page's tabs are shown: its local admin switches it
// (shared/location/features.ts).
import { DESCRIBED, TAB_FEATURES, type Feature, type Features } from '../../../../shared/location/features';
import { useT } from '../../../i18n';
import { Card } from '../../components';

/** `tabs`: the labels of the tabs that can be hidden, by id (as the page names them). */
export function FeaturesCard({
  features,
  tabs,
  busy,
  onChange,
}: {
  features: Features;
  tabs: Record<string, string>;
  busy: boolean;
  onChange: (f: Partial<Record<Feature, boolean>>) => void;
}) {
  const t = useT();
  const check = (f: Feature, label: string) => (
    <label className="check">
      <input name={`feat_${f}`} type="checkbox" checked={features[f]} disabled={busy} onChange={(e) => onChange({ [f]: e.target.checked })} />
      <b>{label}</b>
    </label>
  );
  return (
    <>
      <Card>
        <h2>{t('feat_title')}</h2>
        <p className="muted small">{t('feat_text')}</p>
        <ul className="list">
          {DESCRIBED.map((f) => (
            <li key={f}>
              {check(f, t(`feat_${f}`))}
              <p className="muted small">{t(`feat_${f}_text`)}</p>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <h2>{t('feat_tabs')}</h2>
        <p className="muted small">{t('feat_tabs_text')}</p>
        <ul className="list">
          {TAB_FEATURES.filter((f) => tabs[f]).map((f) => (
            <li key={f}>{check(f, tabs[f])}</li>
          ))}
        </ul>
      </Card>
    </>
  );
}
