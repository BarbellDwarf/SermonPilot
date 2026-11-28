import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-[var(--accent-ink)] hover:brightness-110 active:brightness-95 border border-transparent",
  secondary:
    "bg-raised text-mist border border-line hover:border-muted hover:brightness-110 active:brightness-95",
  danger:
    "bg-transparent text-danger border border-danger hover:bg-danger hover:text-[var(--danger-ink)] active:brightness-95",
  ghost: "bg-transparent text-muted border border-transparent hover:text-mist hover:bg-raised active:bg-ink",
};

export function buttonClass(variant: ButtonVariant = "secondary", extra = ""): string {
  return `inline-flex min-h-[44px] items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold transition-[background-color,border-color,color,filter] duration-150 ${variants[variant]} ${extra}`;
}

export const selectedClass =
  "border-selected-line bg-selected text-mist shadow-none";

export function Button({ variant = "secondary", className = "", type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`${buttonClass(variant)} disabled:cursor-not-allowed disabled:opacity-45 ${className}`}
      {...rest}
    />
  );
}

const chipTones = {
  ok: "text-ok border-ok",
  warn: "text-warn border-warn",
  error: "text-danger border-danger",
  danger: "text-danger border-danger",
  info: "text-info border-info",
  neutral: "text-muted border-line",
  accent: "text-accent border-accent",
} satisfies Record<string, string>;

export type ChipTone = keyof typeof chipTones;

export function Chip({ tone = "neutral", children }: { tone?: ChipTone; children: ReactNode }) {
  const toneClass = chipTones[tone] ?? chipTones.neutral;
  return (
    <span
      className={`inline-flex min-h-[24px] max-w-full items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-xs uppercase leading-4 tracking-wide ${toneClass}`}
    >
      {children}
    </span>
  );
}

const menuItemClass =
  "flex min-h-[44px] w-full items-center rounded-md px-3 text-left text-sm font-medium text-mist transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-45";

const iconPaths = {
  home: "M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z",
  plus: "M12 5v14M5 12h14",
  library: "M4 5h7v14H4zM13 5h7v14h-7z",
  jobs: "M4 6h16M4 12h16M4 18h16",
  settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 12h2M18 12h2M12 4v2M12 18v2",
  chevron: "M6 9l6 6 6-6",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  upload: "M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
} as const;

export type IconName = keyof typeof iconPaths;

export function Icon({
  name,
  className = "h-5 w-5",
  strokeWidth = 1.8,
}: {
  name: IconName;
  className?: string;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      {name === "more" ? (
        <>
          <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
          <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
        </>
      ) : (
        <path d={iconPaths[name]} strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function staggerStyle(index: number): CSSProperties {
  return { "--stagger": Math.min(index, 8) } as CSSProperties;
}

export interface MenuItem {
  label: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  testId?: string;
  expanded?: boolean;
  controls?: string;
}

interface MenuProps {
  items: MenuItem[];
  trigger: ReactNode;
  label: string;
  header?: ReactNode;
  align?: "left" | "right";
  side?: "top" | "bottom";
  triggerClassName?: string;
  menuClassName?: string;
  menuTestId?: string;
  triggerTestId?: string;
}

const MENU_GAP = 8;
const VIEWPORT_MARGIN = 8;

interface MenuPosition {
  top: number;
  left: number;
  side: "top" | "bottom";
}

export function Menu({
  items,
  trigger,
  label,
  header,
  align = "right",
  side = "bottom",
  triggerClassName,
  menuClassName = "",
  menuTestId,
  triggerTestId,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<MenuPosition | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pointerInsideRef = useRef(false);
  const menuId = `menu-${useId()}`;

  const place = useCallback(() => {
    const triggerEl = triggerRef.current;
    const panelEl = panelRef.current;
    if (!triggerEl || !panelEl) return;
    const rect = triggerEl.getBoundingClientRect();
    const width = panelEl.offsetWidth;
    const height = panelEl.offsetHeight;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const below = rect.bottom + MENU_GAP;
    const above = rect.top - MENU_GAP - height;
    const fitsBelow = below + height <= viewportHeight - VIEWPORT_MARGIN;
    const fitsAbove = above >= VIEWPORT_MARGIN;
    const flipped = side === "bottom" ? !fitsBelow && fitsAbove : !fitsAbove && fitsBelow;
    const placed = flipped ? (side === "bottom" ? "top" : "bottom") : side;
    const rawTop = placed === "bottom" ? below : above;
    const maxTop = Math.max(VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
    const top = Math.min(Math.max(rawTop, VIEWPORT_MARGIN), maxTop);
    const rawLeft = align === "right" ? rect.right - width : rect.left;
    const maxLeft = Math.max(VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
    const left = Math.min(Math.max(rawLeft, VIEWPORT_MARGIN), maxLeft);
    setPosition((prev) =>
      prev && prev.top === top && prev.left === left && prev.side === placed
        ? prev
        : { top, left, side: placed },
    );
  }, [align, side]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      const inside = Boolean(wrapRef.current?.contains(target) || panelRef.current?.contains(target));
      pointerInsideRef.current = inside;
      if (!inside) setOpen(false);
    };
    const onPointerUp = () => {
      pointerInsideRef.current = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (pointerInsideRef.current) return;
      const next = event.relatedTarget as Node | null;
      if (!next) return;
      if (wrapRef.current?.contains(next) || panelRef.current?.contains(next)) return;
      setOpen(false);
    };
    const onWindowBlur = () => setOpen(false);
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusout", onFocusOut);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !position) return;
    menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open, position]);

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
      return;
    }
    const entries = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [],
    );
    if (entries.length === 0) return;
    const current = entries.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = (current + 1) % entries.length;
    if (event.key === "ArrowUp") next = (current - 1 + entries.length) % entries.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = entries.length - 1;
    if (next === null) return;
    event.preventDefault();
    entries[next]?.focus();
  };

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        id={`${menuId}-trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        title={label}
        data-testid={triggerTestId}
        onClick={() => setOpen((value) => !value)}
        className={triggerClassName ?? buttonClass()}
      >
        {trigger}
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              data-side={position?.side ?? side}
              style={{
                top: position?.top ?? VIEWPORT_MARGIN,
                left: position?.left ?? VIEWPORT_MARGIN,
              }}
              className={`menu-panel fixed z-40 flex max-h-[min(60vh,20rem)] w-56 flex-col overflow-y-auto rounded-lg border border-line bg-surface p-2 shadow-menu ${
                position ? "" : "pointer-events-none opacity-0"
              } ${menuClassName}`}
            >
              {header ? <div className="border-b border-line px-3 pb-2 pt-1">{header}</div> : null}
              <div
                ref={menuRef}
                id={menuId}
                role="menu"
                aria-label={label}
                data-testid={menuTestId}
                onKeyDown={onMenuKeyDown}
                className="flex flex-col gap-1 pt-1"
              >
                {items.map((item, index) => (
                  <button
                    key={index}
                    type="button"
                    role="menuitem"
                    data-testid={item.testId}
                    disabled={item.disabled}
                    aria-expanded={item.expanded}
                    aria-controls={item.controls}
                    onClick={() => {
                      setOpen(false);
                      triggerRef.current?.focus();
                      item.onSelect();
                    }}
                    className={`${menuItemClass} ${item.danger ? "text-danger" : ""}`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

export function EnvSourceBadge({ source }: { source: string | undefined }) {
  if (!source || source === "db" || source === "default") return null;
  return (
    <span
      className="inline-flex min-h-[24px] max-w-full items-center gap-1 rounded-sm border border-info px-2 py-0.5 font-mono text-xs text-info"
      title={`This value is supplied by the ${source} environment variable and overrides the saved setting while it is set.`}
    >
      <span aria-hidden="true">env</span>
      <span className="truncate">{source}</span>
    </span>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-lg border border-line bg-surface p-4 ${className}`}>{children}</div>;
}

export function ClampText({
  text,
  className = "",
  lines = 1,
}: {
  text: string;
  className?: string;
  lines?: 1 | 2;
}) {
  return (
    <span
      title={text}
      className={`${lines === 1 ? "truncate" : "line-clamp-2"} block min-w-0 ${className}`}
    >
      {text}
    </span>
  );
}

export function PageHeader({
  title,
  sub,
  actions,
}: {
  title: string;
  sub?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1
          title={title}
          className="line-clamp-2 text-2xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]"
        >
          {title}
        </h1>
        {sub ? <p className="mt-1 max-w-prose text-sm text-muted">{sub}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionCard({
  n,
  title,
  sub,
  children,
}: {
  n?: number;
  title: string;
  sub?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-lg border border-line bg-surface p-4">
      <div className="flex items-start gap-3">
        {n !== undefined ? (
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-raised font-mono text-sm font-bold text-accent"
          >
            {n}
          </span>
        ) : null}
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug">{title}</h2>
          {sub ? <p className="mt-1 max-w-prose text-sm text-muted">{sub}</p> : null}
        </div>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export const inputCls =
  "min-h-[44px] w-full min-w-0 rounded-md border border-line bg-ink px-3 text-sm text-mist transition-colors duration-150 placeholder:text-muted hover:border-muted focus-visible:border-accent";
export const labelCls = "text-xs font-medium text-muted";

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <label htmlFor={htmlFor} className={labelCls}>
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {hint ? <p className="mt-1 max-w-prose text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
  source,
  testId,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  source?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-full items-start gap-3 rounded-md border border-line p-3 text-left transition-colors duration-150 hover:border-muted"
    >
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-6 w-11 shrink-0 items-center rounded-full border border-line p-0.5 transition-colors duration-150 ${
          checked ? "justify-end border-accent bg-accent" : "justify-start bg-ink"
        }`}
      >
        <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
      </span>
      <span className="min-w-0 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{label}</span>
          <EnvSourceBadge source={source} />
        </span>
        {hint ? <span className="block text-muted">{hint}</span> : null}
      </span>
    </button>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  testId,
  disabled = false,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  testId?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md disabled:cursor-not-allowed disabled:opacity-45"
    >
      <span
        aria-hidden="true"
        className={`flex h-6 w-11 shrink-0 items-center rounded-full border border-line p-0.5 transition-colors duration-150 ${
          checked ? "justify-end border-accent bg-accent" : "justify-start bg-ink"
        }`}
      >
        <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
      </span>
    </button>
  );
}

export function Fieldset({
  legend,
  help,
  children,
}: {
  legend: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <fieldset className="min-w-0 rounded-md border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{legend}</legend>
      {help ? <p className="mt-0.5 text-xs text-muted">{help}</p> : null}
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </fieldset>
  );
}

export function Advanced({
  label = "Advanced",
  children,
  open = false,
}: {
  label?: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details open={open} className="min-w-0 rounded-md border border-line p-3">
      <summary className="min-h-[44px] cursor-pointer text-xs font-semibold text-muted">
        {label}
      </summary>
      <div className="mt-2 flex flex-col gap-3">{children}</div>
    </details>
  );
}

export interface DirtyRegistry {
  set: (id: string, dirty: boolean) => void;
  remove: (id: string) => void;
  activeSave: string | null;
}

export const DirtyRegistryContext = createContext<DirtyRegistry | null>(null);

function useDirtyRegistration(dirty: boolean) {
  const registry = useContext(DirtyRegistryContext);
  const id = useId();
  useLayoutEffect(() => {
    if (!registry) return;
    registry.set(id, dirty);
    return () => registry.remove(id);
  }, [registry, id, dirty]);
  return { registry, id };
}

export function SaveBar({
  dirty,
  busy = false,
  error = null,
  onSave,
  label,
}: {
  dirty: boolean;
  busy?: boolean;
  error?: string | null;
  onSave: () => void;
  label: string;
}) {
  const { registry, id } = useDirtyRegistration(dirty);
  const previousDirty = useRef(dirty);
  const saveRequested = useRef(false);
  const statusRef = useRef<HTMLSpanElement>(null);
  const [saved, setSaved] = useState(false);
  const [lingering, setLingering] = useState(false);

  useEffect(() => {
    let timeout: number | undefined;
    if (previousDirty.current && !dirty) {
      setSaved(true);
      setLingering(false);
      timeout = window.setTimeout(() => {
        setSaved(false);
        setLingering(true);
      }, 3000);
    } else if (dirty) {
      setSaved(false);
      setLingering(false);
      saveRequested.current = false;
    }
    previousDirty.current = dirty;
    return () => {
      if (timeout !== undefined) window.clearTimeout(timeout);
    };
  }, [dirty]);

  useEffect(() => {
    if (dirty || !saved || !saveRequested.current) return;
    saveRequested.current = false;
    statusRef.current?.focus();
  }, [dirty, saved]);

  const visible = dirty || saved;
  if ((!visible && !lingering) || (registry?.activeSave && registry.activeSave !== id)) return null;

  return (
    <div
      data-testid={visible ? "settings-save-bar" : undefined}
      className={
        visible
          ? "sticky bottom-[calc(var(--chrome-bottom)+0.5rem)] z-10 -mx-4 -mb-4 mt-4 flex flex-wrap items-center gap-2 border-t border-line bg-surface/95 px-4 py-3 shadow-sticky backdrop-blur md:static md:mx-0 md:mb-0 md:border-0 md:bg-transparent md:p-0 md:shadow-none"
          : "sr-only"
      }
    >
      {dirty ? (
        <Button
          variant="secondary"
          onClick={() => {
            saveRequested.current = true;
            onSave();
          }}
          disabled={busy}
          aria-busy={busy}
        >
          {busy ? "Saving…" : label}
        </Button>
      ) : null}
      {error ? (
        <span className="text-xs text-danger" role="alert">
          {error}
        </span>
      ) : dirty ? (
        <span className="text-xs text-warn" role="status">
          Unsaved changes.
        </span>
      ) : (
        <span ref={statusRef} tabIndex={-1} className="rounded-sm text-xs text-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent" role="status">
          Saved.
        </span>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`skeleton-shimmer rounded-md bg-raised ${className}`} />
  );
}

export function SkeletonList({
  rows = 3,
  variant = "card",
  rowHeight = 64,
}: {
  rows?: number;
  variant?: "card" | "row";
  rowHeight?: number;
}) {
  if (variant === "row") {
    return (
      <div aria-hidden="true" className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3" style={{ height: rowHeight }}>
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-2/5" />
              <Skeleton className="mt-2 h-3 w-1/4" />
            </div>
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="h-6 w-20 shrink-0" />
          </div>
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-lg border border-line bg-surface p-4">
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="mt-2 h-4 w-4/5" />
          <Skeleton className="mt-2 h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function useBriefLoading(delayMs = 650): boolean {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setLoading(false), delayMs);
    return () => window.clearTimeout(t);
  }, [delayMs]);
  return loading;
}

export function EmptyState({
  title,
  body,
  action,
  compact = false,
}: {
  title: string;
  body: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-start gap-2 rounded-lg border border-dashed border-line bg-surface ${
        compact ? "p-3" : "p-6"
      }`}
    >
      <p className={`font-semibold ${compact ? "text-sm" : "text-base"}`}>{title}</p>
      <p className="max-w-prose text-sm text-muted">{body}</p>
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="confirm-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-6 text-mist backdrop:bg-black/60"
    >
      <h2 id="confirm-title" className="text-lg font-semibold">
        {title}
      </h2>
      <p className="mt-2 text-sm text-muted">{body}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>{cancelLabel}</Button>
        <Button
          variant="danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

export function Sheet({
  open,
  title,
  onClose,
  children,
  testId,
  closeLabel = "Done",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  testId?: string;
  closeLabel?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = `sheet-${useId()}`;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid={testId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const rect = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        ) {
          onClose();
        }
      }}
      className="sheet-panel fixed inset-x-0 bottom-0 top-auto m-0 max-h-[90dvh] w-full max-w-none overflow-y-auto overscroll-contain rounded-t-xl border-t border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-mist shadow-menu backdrop:bg-black/60"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <Button onClick={onClose} autoFocus aria-label={`Close ${title}`}>
          {closeLabel}
        </Button>
      </div>
      <div className="mt-4 flex flex-col gap-4">{children}</div>
    </dialog>
  );
}

export function Meter({ level, state }: { level: number; state: "ok" | "warn" | "error" }) {
  return (
    <div
      className="meter-track h-10 w-1.5 shrink-0 overflow-hidden rounded-full"
      role="img"
      aria-label={`level ${level} percent, ${state}`}
    >
      <div className="flex h-full flex-col justify-end">
        <div className={`meter-fill-${state} w-full`} style={{ height: `${level}%` }} />
      </div>
    </div>
  );
}
