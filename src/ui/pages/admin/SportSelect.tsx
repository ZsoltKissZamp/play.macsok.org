// One of the sports, chosen from a list: for a table, and for a table type.
import type { Sport } from '../../../../shared/types';
import { useSports } from '../../components';

export function SportSelect({ value, onChange }: { value: Sport; onChange: (s: Sport) => void }) {
  const sports = useSports();
  return (
    <select name="sport" value={value} onChange={(e) => onChange(e.target.value as Sport)}>
      {sports.ids.map((x) => (
        <option key={x} value={x}>
          {sports.name(x)}
        </option>
      ))}
    </select>
  );
}
