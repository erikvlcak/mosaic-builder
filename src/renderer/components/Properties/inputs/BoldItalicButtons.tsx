interface Props {
  /** Names the group for assistive technology. */
  label: string;
  bold: boolean;
  italic: boolean;
  onChange: (patch: { bold: boolean } | { italic: boolean }) => void;
}

export function BoldItalicButtons({
  label,
  bold,
  italic,
  onChange,
}: Props): JSX.Element {
  return (
    <div className="seg" role="group" aria-label={label}>
      <button
        type="button"
        className="btn"
        aria-label="Bold"
        aria-pressed={bold}
        title="Bold"
        onClick={() => onChange({ bold: !bold })}
        style={{ fontWeight: 700, minWidth: 32 }}
      >
        B
      </button>
      <button
        type="button"
        className="btn"
        aria-label="Italic"
        aria-pressed={italic}
        title="Italic"
        onClick={() => onChange({ italic: !italic })}
        style={{ fontStyle: "italic", minWidth: 32 }}
      >
        I
      </button>
    </div>
  );
}
