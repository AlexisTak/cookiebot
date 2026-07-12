import type { DiscordChannel, DiscordRole } from "@/lib/discord";

// Shared by every text-ish control so they cannot drift apart. The chevron on
// the selects used to be a hardcoded grey (#888) baked into a data URI, which
// belonged to neither roast; it is drawn with currentColor now via a mask, so
// it inherits the field's own text colour in both themes.
// max-w-lg is the readability cap: the cards around these are now full width,
// but a text input stretched across a 27" monitor is miserable to read and to
// aim at. The label and description above it are free to run wider.
const CONTROL =
  "w-full max-w-lg rounded-lg border border-[var(--border)] bg-[var(--bg-light)] px-3 py-2 text-sm text-[var(--text)] outline-none transition-colors placeholder:text-[var(--text-muted)] hover:border-[var(--highlight)] focus:border-[var(--primary)]";

const CHEVRON_MASK =
  "url(\"data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M5 7.5 10 12.5 15 7.5'/%3E%3C/svg%3E\")";

const STYLES = {
  field: "flex flex-col gap-1.5",
  label: "text-sm font-medium text-[var(--text)]",
  description: "text-sm leading-relaxed text-[var(--text-muted)]",
  // Capped to match the select inside it: the chevron is positioned against
  // this box's right edge, so a full-width wrapper would strand it in space.
  selectWrap: "relative max-w-lg",
  select: `${CONTROL} cursor-pointer appearance-none pr-9`,
  selectChevron:
    "pointer-events-none absolute right-3 top-1/2 h-3 w-3 -translate-y-1/2 bg-[var(--text-muted)]",
  input: CONTROL,
  textarea: `${CONTROL} min-h-24 resize-y`,
  checkboxRow: "flex items-center justify-between gap-4",
  checkboxText: "flex flex-col gap-1",
  toggleLabel: "relative inline-flex h-6 w-11 shrink-0 cursor-pointer",
  toggleTrack:
    "absolute inset-0 rounded-full bg-[var(--border)] transition-colors peer-checked:bg-[var(--primary)] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--primary)]",
  toggleKnob:
    "pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 translate-x-0 rounded-full bg-[var(--bg)] shadow transition-transform peer-checked:translate-x-5",
  toggleInput: "peer sr-only",
};

function Chevron() {
  return (
    <span
      aria-hidden="true"
      className={STYLES.selectChevron}
      style={{
        maskImage: CHEVRON_MASK,
        WebkitMaskImage: CHEVRON_MASK,
        maskRepeat: "no-repeat",
        maskSize: "contain",
      }}
    />
  );
}

function FieldShell({
  label,
  description,
  children,
}: {
  label?: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={STYLES.field}>
      {label && <label className={STYLES.label}>{label}</label>}
      {description && <p className={STYLES.description}>{description}</p>}
      {children}
    </div>
  );
}

export function ChannelField({
  label,
  description,
  name,
  defaultValue,
  channels,
  onChange,
}: {
  label?: string;
  description?: string;
  name: string;
  defaultValue: string | null;
  channels: DiscordChannel[];
  onChange?: (value: string) => void;
}) {
  return (
    <FieldShell label={label} description={description}>
      <div className={STYLES.selectWrap}>
        <select
          key={defaultValue ?? ""}
          name={name}
          aria-label={label ?? name}
          defaultValue={defaultValue ?? ""}
          className={STYLES.select}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        >
          <option value="">Aucun</option>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
    </FieldShell>
  );
}

export function RoleField({
  label,
  description,
  name,
  defaultValue,
  roles,
  onChange,
}: {
  label?: string;
  description?: string;
  name: string;
  defaultValue: string | null;
  roles: DiscordRole[];
  onChange?: (value: string) => void;
}) {
  return (
    <FieldShell label={label} description={description}>
      <div className={STYLES.selectWrap}>
        <select
          key={defaultValue ?? ""}
          name={name}
          aria-label={label ?? name}
          defaultValue={defaultValue ?? ""}
          className={STYLES.select}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        >
          <option value="">Aucun</option>
          {roles.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
    </FieldShell>
  );
}

export function SelectField({
  label,
  description,
  name,
  defaultValue,
  options,
  onChange,
}: {
  label: string;
  description?: string;
  name: string;
  defaultValue: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
}) {
  return (
    <FieldShell label={label} description={description}>
      <div className={STYLES.selectWrap}>
        <select
          key={defaultValue ?? ""}
          name={name}
          defaultValue={defaultValue}
          className={STYLES.select}
          onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Chevron />
      </div>
    </FieldShell>
  );
}

export function TextAreaField({
  label,
  description,
  name,
  defaultValue,
  onChange,
}: {
  label: string;
  description?: string;
  name: string;
  defaultValue: string;
  onChange?: (value: string) => void;
}) {
  return (
    <FieldShell label={label} description={description}>
      <textarea
        name={name}
        defaultValue={defaultValue}
        className={STYLES.textarea}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      />
    </FieldShell>
  );
}

export function TextField({
  label,
  description,
  name,
  defaultValue,
  onChange,
}: {
  label: string;
  description?: string;
  name: string;
  defaultValue: string | null;
  onChange?: (value: string) => void;
}) {
  return (
    <FieldShell label={label} description={description}>
      <input
        type="text"
        name={name}
        defaultValue={defaultValue ?? ""}
        className={STYLES.input}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      />
    </FieldShell>
  );
}

export function ToggleField({
  label,
  description,
  name,
  defaultChecked,
  onChange,
}: {
  label: string;
  description?: string;
  name: string;
  defaultChecked: boolean;
  onChange?: (value: boolean) => void;
}) {
  return (
    <div className={STYLES.checkboxRow}>
      <div className={STYLES.checkboxText}>
        <label htmlFor={name} className={STYLES.label}>
          {label}
        </label>
        {description && <p className={STYLES.description}>{description}</p>}
      </div>
      <label className={STYLES.toggleLabel}>
        <input
          type="checkbox"
          id={name}
          name={name}
          defaultChecked={defaultChecked}
          className={STYLES.toggleInput}
          onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
        />
        <span className={STYLES.toggleTrack} />
        <span className={STYLES.toggleKnob} />
      </label>
    </div>
  );
}
