const STYLES = {
  card: "overflow-hidden rounded-2xl border border-[var(--border-muted)] bg-[var(--bg)] shadow-[var(--shadow-crumb)]",
  header: "px-6 pt-6 pb-5",
  title: "display text-lg text-[var(--text)]",
  description: "mt-1.5 text-sm leading-relaxed text-[var(--text-muted)]",
  body: "flex flex-col gap-6 px-6 pt-6 pb-6",
};

interface Props {
  title: string;
  description?: string;
  children: React.ReactNode;
}

export default function SettingsCard({ title, description, children }: Props) {
  return (
    <section className={STYLES.card}>
      <div className={STYLES.header}>
        <h2 className={STYLES.title}>{title}</h2>
        {description && <p className={STYLES.description}>{description}</p>}
      </div>
      {/* The docker holes of a pricked sablé, standing in for the hairline rule. */}
      <div className="perforation" aria-hidden="true" />
      <div className={STYLES.body}>{children}</div>
    </section>
  );
}
