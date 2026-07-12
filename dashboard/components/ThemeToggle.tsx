"use client";

const STYLES = {
  button:
    "flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-light)] hover:text-[var(--text)]",
  icon: "h-4 w-4",
};

// A cup for latte, a bean for espresso. The button always shows the roast you
// would switch *to*, and which one that is comes straight from data-theme on
// <html> (see .when-latte / .when-espresso in globals.css). Keeping the current
// theme out of React state means no hydration mismatch and no flash: the server
// renders both icons and CSS hides the wrong one before paint.
function BeanIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <ellipse cx="10" cy="10" rx="5" ry="7" transform="rotate(-35 10 10)" />
      <path d="M6.5 13.5c1.2-1.2 1.6-2.6 1.2-4.2-.4-1.6 0-3 1.3-4.3" />
    </svg>
  );
}

function CupIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M4 7.5h10v4.5a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7.5Z" />
      <path d="M14 8.75h1.25a2 2 0 0 1 0 4H14" />
      <path d="M6.75 4.5v-1M9.75 4.5v-1M12.75 4.5v-1" />
    </svg>
  );
}

export default function ThemeToggle() {
  function toggle() {
    const root = document.documentElement;
    const next = root.dataset.theme === "espresso" ? "latte" : "espresso";
    root.dataset.theme = next;
    try {
      localStorage.setItem("roast", next);
    } catch {
      // Storage denied (private browsing): the roast still applies to this
      // page, it just will not be remembered on the next load.
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={STYLES.button}
      title="Changer de thème"
      aria-label="Changer de thème"
    >
      <BeanIcon className={`${STYLES.icon} when-latte`} />
      <CupIcon className={`${STYLES.icon} when-espresso`} />
    </button>
  );
}
