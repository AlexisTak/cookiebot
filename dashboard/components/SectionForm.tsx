"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

const STYLES = {
  // The form fills its container; the individual controls are capped in
  // Field.tsx instead. A card can be wide and still hold a readable input.
  form: "flex flex-col gap-6",
  footer: "flex items-center gap-3",
  submitButton:
    "cursor-pointer self-start rounded-lg bg-[var(--primary)] px-6 py-2.5 text-sm font-semibold text-[var(--on-primary)] shadow-[var(--shadow-crumb)] transition-[background-color,opacity] hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[var(--border-muted)] disabled:text-[var(--text-muted)] disabled:opacity-100 disabled:shadow-none",
  dirtyText: "text-sm text-[var(--text-muted)]",
  savedText: "text-sm font-medium text-[var(--success)]",
  errorText: "text-sm font-medium text-[var(--danger)]",
};

interface Props {
  action: (formData: FormData) => Promise<void>;
  children: React.ReactNode;
}

export default function SectionForm({ action, children }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  function handleSubmit(formData: FormData) {
    setStatus("idle");
    startTransition(async () => {
      try {
        await action(formData);
        setStatus("saved");
        setDirty(false);
        router.refresh();
      } catch (err) {
        console.error(err);
        setStatus("error");
      }
    });
  }

  return (
    <form
      action={handleSubmit}
      onChange={() => {
        setDirty(true);
        setStatus("idle");
      }}
      className={STYLES.form}
    >
      <div className="flex flex-col gap-6">{children}</div>
      <div className={STYLES.footer}>
        <button
          type="submit"
          disabled={isPending || !dirty}
          className={STYLES.submitButton}
        >
          {isPending ? "Enregistrement…" : "Enregistrer"}
        </button>
        <span role="status" aria-live="polite">
          {dirty && !isPending && status === "idle" && (
            <span className={STYLES.dirtyText}>Modifications non enregistrées</span>
          )}
          {status === "saved" && <span className={STYLES.savedText}>Enregistré</span>}
          {status === "error" && (
            <span className={STYLES.errorText}>
              L&apos;enregistrement a échoué. Réessaie.
            </span>
          )}
        </span>
      </div>
    </form>
  );
}
