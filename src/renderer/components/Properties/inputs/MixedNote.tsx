/**
 * Says that several objects differ, where no field can say it itself. The
 * control points to `id` with `aria-describedby`, or only the eye gets it.
 */
export function MixedNote({ id }: { id: string }): JSX.Element {
  return (
    <span id={id} className="mixed-note">
      Mixed
    </span>
  );
}
