const STYLES = {
  wrap: "mb-6",
  title: "text-2xl text-[var(--text)]",
  // The count sits under the title as plain prose, not as a badge: it is context
  // for the settings below, not a thing to act on.
  meta: "mt-1.5 text-sm text-[var(--text-muted)]",
};

interface Props {
  title: string;
  meta?: string;
}

export default function PageHeader({ title, meta }: Props) {
  return (
    <div className={STYLES.wrap}>
      <h1 className={STYLES.title}>{title}</h1>
      {meta && <p className={STYLES.meta}>{meta}</p>}
    </div>
  );
}
