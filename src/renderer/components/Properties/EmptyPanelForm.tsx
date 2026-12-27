interface Props {
  hidden: boolean;
  onToggleHidden: () => void;
  onDelete: () => void;
}

export function EmptyPanelForm({
  hidden,
  onToggleHidden,
  onDelete,
}: Props): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="field">
        <span className="field-label">Empty panel</span>
        <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn"
            onClick={onToggleHidden}
            title={
              hidden
                ? "Show this panel again. An empty one is a gray box in exports."
                : "Leave this panel's place blank in exports"
            }
          >
            {hidden ? "Show" : "Hide"}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={onDelete}
            title="Remove this panel; click the gap to add it back"
          >
            Delete
          </button>
        </div>
      </div>
      <p
        style={{
          margin: 0,
          fontSize: 11,
          color: "var(--c-text-muted)",
          lineHeight: 1.4,
        }}
      >
        In exports an empty panel is a gray box, and a hidden one leaves its
        place blank. Delete removes the panel; click the gap to add it back.
      </p>
    </div>
  );
}
