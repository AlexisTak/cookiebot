import Link from "next/link";

const STYLES = {
  tile: "flex flex-col gap-1 rounded-xl border border-[var(--border-muted)] bg-[var(--bg)] px-4 py-3.5",
  tileLink:
    "transition-colors hover:border-[var(--primary)] focus-visible:border-[var(--primary)]",
  // The number wears text ink, never an accent colour: a value is data, not a
  // category, and colouring it says something the data does not mean.
  value: "display text-2xl leading-none text-[var(--text)] tabular-nums",
  label: "text-xs font-medium text-[var(--text-muted)]",
  hint: "text-xs text-[var(--text-muted)]/80",
};

interface Props {
  label: string;
  value: string;
  hint?: string;
  href?: string;
}

export default function StatTile({ label, value, hint, href }: Props) {
  const body = (
    <>
      <span className={STYLES.value}>{value}</span>
      <span className={STYLES.label}>{label}</span>
      {hint && <span className={STYLES.hint}>{hint}</span>}
    </>
  );

  if (href) {
    return (
      <Link href={href} className={`${STYLES.tile} ${STYLES.tileLink}`}>
        {body}
      </Link>
    );
  }

  return <div className={STYLES.tile}>{body}</div>;
}
