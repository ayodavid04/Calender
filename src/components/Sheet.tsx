"use client";

import { useEffect } from "react";
import { Icon } from "./Icon";

/** Bottom sheet on phones, centred dialog on wider screens. */
export function Sheet({
  title,
  onClose,
  children,
  footer,
  width = "md:max-w-[480px]",
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6" role="dialog" aria-modal aria-label={title}>
      <div className="anim-fade absolute inset-0 bg-[rgba(20,17,12,0.32)] backdrop-blur-[1px]" onClick={onClose} />
      <div
        className={`anim-sheet relative flex max-h-[92dvh] w-full flex-col rounded-t-[var(--radius-lg)] border border-line bg-surface shadow-[var(--shadow-float)] md:rounded-[var(--radius-lg)] ${width}`}
      >
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong md:hidden" />
        <div className="flex items-center justify-between px-5 pb-1 pt-3 md:pt-4">
          <h2 className="font-display text-[15px] font-semibold">{title}</h2>
          <button onClick={onClose} className="-mr-1.5 rounded-[var(--radius-sm)] p-1.5 text-muted hover:bg-hover hover:text-ink" aria-label="Close">
            <Icon name="x" size={17} />
          </button>
        </div>
        <div className="thin-scroll overflow-y-auto px-5 pb-5 pt-3">{children}</div>
        {footer && (
          <div className="flex items-center gap-1.5 border-t border-line px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-5">
      <span className="mb-1.5 block text-[12px] font-medium text-muted">{label}</span>
      {children}
      {hint && <p className="mt-1.5 text-[12px] leading-relaxed text-muted">{hint}</p>}
    </div>
  );
}

export const inputClass =
  "w-full rounded-[var(--radius-md)] border border-transparent bg-sunken px-3 py-2 text-ink outline-none transition-colors duration-200 placeholder:text-muted hover:border-line focus:border-accent focus:bg-surface";

export const smallSelect =
  "rounded-[var(--radius-sm)] border border-transparent bg-sunken px-2 py-1 text-ink outline-none hover:border-line focus:border-accent";

const button = "inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-md)] px-3.5 py-2 text-[13px] font-medium transition-colors duration-200";
export const primaryButton = `${button} bg-accent text-accent-ink hover:brightness-110`;
export const ghostButton = `${button} text-ink-2 hover:bg-hover hover:text-ink`;
export const outlineButton = `${button} border border-line text-ink hover:bg-hover`;

/** Pill-style segmented control, used for Flexible/Fixed, priority, calendar views. */
export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  className = "",
}: {
  value: T;
  options: { value: T; label: React.ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`inline-flex rounded-[var(--radius-md)] bg-sunken p-[3px] ${className}`}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={`flex flex-1 items-center justify-center gap-1.5 rounded-[6px] px-3 py-[5px] text-[13px] font-medium transition-all duration-200 ${
            value === o.value ? "bg-surface text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
