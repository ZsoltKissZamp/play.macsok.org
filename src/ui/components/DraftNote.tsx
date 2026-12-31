// Above a form that goes on from a draft: says so, with a button to start over.
import { useT } from '../../i18n';
import { Button } from './controls';

export function DraftNote({ onDrop }: { onDrop: () => void }) {
  const t = useT();
  return (
    <div className="alert alert-ok row between" role="status">
      <span>{t('tn_draft_on')}</span>
      <Button type="button" size="dense" onClick={onDrop}>
        {t('tn_draft_drop')}
      </Button>
    </div>
  );
}
