export const HALO_TITLE = "Outline for contrast";

interface Props {
  label: string;
  title?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function CheckField({
  label,
  title,
  checked,
  onChange,
}: Props): JSX.Element {
  return (
    <label className="field" title={title}>
      <span className="field-label">{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
    </label>
  );
}
