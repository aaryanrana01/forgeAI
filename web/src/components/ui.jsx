import { pct } from "../api";

/* Shared building blocks. Everything uses the semantic colour tokens from index.css,
   so it works in light and dark mode without per-component dark: classes. */

export function Card({ children, className = "", as: Tag = "div", ...props }) {
  return (
    <Tag className={`bg-panel border border-line rounded-xl shadow-card ${className}`} {...props}>
      {children}
    </Tag>
  );
}

export function PageHeader({ title, sub, actions, eyebrow }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
      <div className="min-w-0">
        {eyebrow}
        <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
        {sub && <p className="text-muted mt-1.5 max-w-[68ch]">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Button({ children, variant = "primary", size = "md", className = "", ...props }) {
  const v = {
    primary:
      "ember-bg text-white shadow-[0_1px_0_rgb(255_255_255_/_0.25)_inset,0_2px_8px_-2px_rgb(255_95_31_/_0.55)] hover:brightness-[1.06] disabled:opacity-50 disabled:shadow-none",
    secondary: "bg-panel text-fg border border-line hover:border-line-strong hover:bg-panel-2 disabled:opacity-50",
    ghost: "text-muted hover:text-fg hover:bg-panel-2 disabled:opacity-50",
  }[variant];
  const s = { sm: "h-8 px-3 text-[13px]", md: "h-9 px-4 text-sm", lg: "h-11 px-5 text-[15px]" }[size];
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background,border,filter] disabled:cursor-not-allowed whitespace-nowrap ${s} ${v} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

/* Status badges always pair colour with a symbol, never colour alone. */
const STATUS = {
  pass: ["text-pass bg-pass-soft", "✓"],
  fail: ["text-fail bg-fail-soft", "✕"],
  partial: ["text-warn bg-warn-soft", "~"],
  supported: ["text-pass bg-pass-soft", "✓"],
  unsupported: ["text-fail bg-fail-soft", "✕"],
  refused: ["text-warn bg-warn-soft", "⊘"],
  neutral: ["text-muted bg-panel-2 border border-line", ""],
  live: ["text-ember bg-ember-soft", "●"],
};
export function Badge({ kind = "neutral", children, className = "" }) {
  const [cls, mark] = STATUS[kind] || STATUS.neutral;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ${cls} ${className}`}>
      {mark && <span aria-hidden="true">{mark}</span>}
      {children}
    </span>
  );
}

/* Pass rate drawn with its 95% confidence range (the thin ember line). */
export function RateBar({ rate, ci, width = 120, label = true }) {
  if (rate === null || rate === undefined) return <span className="text-subtle">–</span>;
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative inline-block h-1.5 rounded-full bg-panel-2 border border-line overflow-visible" style={{ width }}>
        <span className="absolute inset-y-0 left-0 rounded-full bg-fg/85" style={{ width: `${rate * 100}%` }} />
        {ci && (
          <span
            className="absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full ember-bg"
            style={{ left: `${ci[0] * 100}%`, width: `${(ci[1] - ci[0]) * 100}%` }}
            title={`95% range ${pct(ci[0])}–${pct(ci[1])}`}
          />
        )}
      </span>
      {label && <span className="font-semibold tabular-nums">{pct(rate)}</span>}
    </span>
  );
}

/* Small ring gauge for a headline score. */
export function Ring({ value, size = 64, stroke = 6, children }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value ?? 0));
  return (
    <span className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="ring-ember" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="var(--ember)" />
            <stop offset="1" stopColor="var(--ember-2)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="url(#ring-ember)" strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={`${c * v} ${c}`}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">{children}</span>
    </span>
  );
}

export function Stat({ label, value, sub, icon: Icon, visual }) {
  return (
    <Card className="p-4 flex items-start justify-between gap-3 min-w-0">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-[13px] text-muted">
          {Icon && <Icon size={14} strokeWidth={2} aria-hidden="true" />}
          {label}
        </div>
        <div className="text-[1.3rem] sm:text-[1.6rem] leading-none font-semibold tracking-[-0.02em] tabular-nums mt-2.5">{value}</div>
        {sub && <div className="text-xs text-subtle mt-1.5">{sub}</div>}
      </div>
      {visual}
    </Card>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex p-1 rounded-lg bg-panel-2 border border-line gap-0.5 max-w-full overflow-x-auto">
      {options.map(([id, text, count]) => (
        <button
          key={id}
          role="tab"
          type="button"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`h-8 px-3 rounded-md text-[13px] font-medium whitespace-nowrap transition-colors ${
            value === id ? "bg-panel text-fg shadow-card border border-line" : "text-muted hover:text-fg border border-transparent"
          }`}
        >
          {text}
          {count !== undefined && <span className="ml-1.5 text-subtle tabular-nums">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function ErrorNote({ error }) {
  if (!error) return null;
  return (
    <div role="alert" className="rounded-lg border border-fail/30 bg-fail-soft text-fail px-4 py-3 text-sm my-4">
      {error}
    </div>
  );
}

export function Skeleton({ className = "" }) {
  return <div className={`animate-pulse rounded-lg bg-panel-2 ${className}`} />;
}

export function Loading() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-64" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
      </div>
      <Skeleton className="h-48" />
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-[13px] font-medium mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-subtle mt-1.5">{hint}</span>}
    </label>
  );
}

export const inputCls =
  "w-full bg-panel border border-line rounded-lg px-3 py-2 text-sm placeholder:text-subtle focus:outline-none focus:border-ember focus:ring-2 focus:ring-ember/20 transition-shadow";

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <Card className="p-10 text-center">
      {Icon && (
        <span className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-panel-2 border border-line text-muted">
          <Icon size={20} aria-hidden="true" />
        </span>
      )}
      <p className="font-medium">{title}</p>
      {children && <p className="text-sm text-muted mt-1 max-w-[52ch] mx-auto">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}
