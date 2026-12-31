// A whole number from 1 up, chosen from a list.
export function NumberSelect({ name, value, max, onChange }: { name: string; value: number; max: number; onChange: (x: number) => void }) {
  return (
    <select name={name} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {Array.from({ length: max }, (_, i) => (
        <option key={i} value={i + 1}>
          {i + 1}
        </option>
      ))}
    </select>
  );
}
