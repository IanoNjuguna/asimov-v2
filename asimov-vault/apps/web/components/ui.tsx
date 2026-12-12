import type { ReactNode } from "react";

/**
 * The pieces every surface is built from.
 *
 * Two rules hold the layout together: a label and its value share one grid, and
 * every figure is monospaced with tabular numerals so columns line up across
 * rows. Nothing here centres itself.
 */

export function SectionHead({
  index,
  title,
  aside,
  note,
}: {
  index: string;
  title: string;
  aside?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="mb-5">
      <div className="flex items-baseline gap-3">
        <span className="font-mono text-micro uppercase tabular-nums text-accentlite">{index}</span>
        <h2 className="text-[12px] font-medium uppercase tracking-[0.18em] text-paper">{title}</h2>
        <span className="mb-[3px] h-px flex-1 bg-rule" aria-hidden />
        {aside ? (
          <span className="font-mono text-micro uppercase text-faint">{aside}</span>
        ) : null}
      </div>
      {note ? <p className="mt-2 max-w-[74ch] text-[13px] leading-[1.5] text-mute">{note}</p> : null}
    </div>
  );
}

/** A label/value pair on a shared two-column grid. */
export function Row({
  label,
  children,
  wide,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`grid gap-x-5 gap-y-1 border-t border-rule py-2.5 ${
        wide ? "grid-cols-1" : "grid-cols-[112px_minmax(0,1fr)] sm:grid-cols-[148px_minmax(0,1fr)]"
      }`}
    >
      <div className="font-mono text-micro uppercase leading-5 text-faint">{label}</div>
      <div className="min-w-0 text-[13px] leading-5 text-paper">{children}</div>
    </div>
  );
}

/** A hash, address or other opaque string: monospace, and never truncated to a lie. */
export function Mono({
  children,
  className = "",
  wrap = "words",
}: {
  children: ReactNode;
  className?: string;
  wrap?: "words" | "any";
}) {
  return (
    <span className={`font-mono ${wrap === "any" ? "break-all" : "break-words"} ${className}`}>
      {children}
    </span>
  );
}

export type Tone = "accent" | "muted" | "warn";

export function Tag({ tone = "muted", children }: { tone?: Tone; children: ReactNode }) {
  const tones: Record<Tone, string> = {
    accent: "border-accentdim text-accentlite",
    muted: "border-rule2 text-mute",
    warn: "border-accentdim text-accentlite",
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-1.5 py-[2px] font-mono text-[10px] uppercase tracking-[0.12em] ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Dot({ state }: { state: "ok" | "idle" | "error" }) {
  const colour =
    state === "ok" ? "bg-accent" : state === "error" ? "bg-accent/40" : "bg-faint";
  return <span className={`inline-block h-[5px] w-[5px] rounded-full ${colour}`} aria-hidden />;
}

type ButtonVariant = "primary" | "quiet" | "warn" | "link";

export function Button({
  variant = "quiet",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  const styles: Record<ButtonVariant, string> = {
    primary:
      "bg-accent text-paper hover:bg-brandbright disabled:bg-ink-700 disabled:text-faint",
    quiet:
      "border border-rule2 text-paper hover:border-mute hover:bg-ink-850 disabled:border-rule disabled:text-faint disabled:hover:bg-transparent",
    warn:
      "border border-accentdim text-accentlite hover:bg-accent/10 disabled:border-rule disabled:text-faint disabled:hover:bg-transparent",
    link: "text-mute hover:text-paper",
  };
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 px-3 py-[7px] font-mono text-[11px] uppercase tracking-[0.1em] transition-colors disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    />
  );
}

/** A labelled input. The unit sits inside the field's right edge. */
export function Field({
  label,
  hint,
  unit,
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  unit?: string;
}) {
  return (
    <label className="block" htmlFor={id}>
      <span className="flex items-baseline justify-between font-mono text-micro uppercase text-faint">
        <span>{label}</span>
        {hint ? <span className="normal-case tracking-normal text-faint">{hint}</span> : null}
      </span>
      <span className="mt-1.5 flex items-stretch border border-rule2 bg-ink-900 focus-within:border-accentdim">
        <input
          {...props}
          id={id}
          className="min-w-0 flex-1 bg-transparent px-2.5 py-[7px] font-mono text-[13px] tabular-nums text-paper outline-none placeholder:text-faint"
        />
        {unit ? (
          <span className="flex items-center border-l border-rule px-2 font-mono text-[11px] uppercase text-faint">
            {unit}
          </span>
        ) : null}
      </span>
    </label>
  );
}

/** A three-pixel progress rule. No gradient, no glow. */
/**
 * A bar split into parts that add up to the whole.
 *
 * Used for an allowance: the part the agent can take now, and the part the
 * validator keeps out of reach. One glance, no arithmetic.
 */
export function SplitBar({
  segments,
  height = 6,
}: {
  segments: Array<{ share: number; tone: "vested" | "locked" | "claimed" }>;
  height?: number;
}) {
  const tone: Record<string, string> = {
    vested: "bg-accent",
    claimed: "bg-brandbright",
    locked: "bg-ink-500",
  };
  return (
    <div
      className="flex w-full overflow-hidden border border-rule2 bg-ink-800"
      style={{ height }}
      role="presentation"
    >
      {segments.map((segment, index) => (
        <div
          key={index}
          className={`${tone[segment.tone]} transition-[width] duration-700`}
          style={{ width: `${Math.max(0, Math.min(100, segment.share))}%` }}
        />
      ))}
    </div>
  );
}

export function Meter({ value, label }: { value: number; label?: string }) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="h-[3px] w-full bg-ink-700">
        <div className="h-full bg-accent transition-[width] duration-700" style={{ width: `${clamped}%` }} />
      </div>
      {label ? <div className="mt-1.5 font-mono text-micro uppercase text-faint">{label}</div> : null}
    </div>
  );
}

export function Note({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "accent" | "error" }) {
  const colours = {
    muted: "border-rule2 text-mute",
    accent: "border-accentdim text-accentlite",
    error: "border-accentdim text-paper",
  } as const;
  return (
    <div className={`border-l-2 pl-3 text-[12px] leading-[1.45] ${colours[tone]}`}>{children}</div>
  );
}
