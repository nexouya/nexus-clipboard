/**
 * UI primitives.
 *
 * Small, unopinionated building blocks shared by every surface. They own
 * appearance and accessibility; callers own layout and behaviour.
 */

import clsx from "clsx";
import { AnimatePresence, motion } from "motion/react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useFloating } from "./useFloating";

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type ButtonSize = "xs" | "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  loading?: boolean;
}

export function Button({
  variant = "secondary",
  size = "sm",
  icon,
  loading,
  className,
  children,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      data-tone={variant}
      data-size={size}
      className={clsx("nx-button no-drag", className)}
    >
      {loading ? <Spinner className="size-3.5" /> : icon}
      {children}
    </button>
  );
}

/** Square icon-only button. */
export function IconButton({
  size = "sm",
  className,
  ...rest
}: Omit<ButtonProps, "children"> & { children?: never; "aria-label": string }) {
  return (
    <Button
      {...rest}
      size={size}
      className={clsx("nx-icon", className)}
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={clsx("animate-spin", className)}
      aria-hidden
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.22" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: ReactNode;
  suffix?: ReactNode;
}

export function Input({ icon, suffix, className, ...rest }: InputProps) {
  return (
    <div
      className={clsx("nx-input group", className)}
    >
      {icon && (
        <span className="pl-2.5 text-text-faint group-focus-within:text-text-muted transition-colors">
          {icon}
        </span>
      )}
      <input
        aria-label={rest.placeholder}
        {...rest}
        className={clsx(
          "peer min-w-0 flex-1 bg-transparent py-1.5 text-[13px] text-text",
          "placeholder:text-text-faint outline-none selectable",
          icon ? "pl-0" : "pl-2.5",
          suffix ? "pr-0" : "pr-2.5",
        )}
      />
      {suffix && <span className="pr-2 text-text-faint">{suffix}</span>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Keyboard shortcut chip
// ---------------------------------------------------------------------------

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={clsx(
        "nx-key inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] px-1.5",
        "bg-surface-3 text-[10.5px] font-medium text-text-muted",
        "border border-border-strong/60 shadow-[0_1px_0_hsl(var(--shadow-color)/0.14)]",
        "font-sans tracking-wide",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function KeyCombo({ keys }: { keys: string[] }) {
  return (
    <span className="inline-flex items-center gap-1">
      {keys.map((key, i) => (
        <Kbd key={`${key}-${i}`}>{key}</Kbd>
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------

export function Badge({
  children,
  color,
  className,
}: {
  children: ReactNode;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "nx-badge inline-flex items-center gap-1 rounded-full px-1.5 py-px",
        "text-[10.5px] font-medium leading-[1.5]",
        className,
      )}
      style={
        color
          ? {
              color: `color-mix(in srgb, ${color} 38%, var(--text))`,
              background: `color-mix(in oklch, ${color} 14%, transparent)`,
              boxShadow: `inset 0 0 0 1px color-mix(in oklch, ${color} 22%, transparent)`,
            }
          : undefined
      }
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Tooltip
// ---------------------------------------------------------------------------

export function Tooltip({
  label,
  children,
  side = "top",
  delay = 380,
}: {
  label: ReactNode;
  children: ReactNode;
  side?: "top" | "bottom" | "left" | "right";
  delay?: number;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const position = useFloating(open, anchorRef, tooltipRef, side, "center");

  const show = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = () => {
    window.clearTimeout(timer.current);
    setOpen(false);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <>
      <span
        ref={anchorRef}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(event) => {
          if (event.target.matches(":focus-visible")) show();
        }}
        onBlur={hide}
        onPointerDown={hide}
        onKeyDown={hide}
        className="inline-flex shrink-0"
      >
        {children}
      </span>
      {open && createPortal(
        <div
          ref={tooltipRef}
          role="tooltip"
          className="nx-tooltip animate-fade-in elevation-2"
          style={position}
        >
          {label}
        </div>,
        document.body,
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

// A compact library can open a second modal. Escape belongs to the topmost
// dialog, even if the two React portals are mounted into different subtrees.
const dialogStack: HTMLDivElement[] = [];

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 460,
  ariaLabel,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  ariaLabel?: string;
}) {
  const titleId = useId();

  const panel = useRef<HTMLDivElement>(null);
  // Snapshot before descendants with autoFocus take focus during the commit.
  const returnFocus = useMemo(() => open ? document.activeElement : null, [open]);
  const dismiss = useRef(onClose);
  useLayoutEffect(() => { dismiss.current = onClose; });

  useLayoutEffect(() => {
    const dialog = panel.current;
    if (!open || !dialog) return;

    const root = dialogStack.at(-1) ?? document.getElementById("root");
    dialogStack.push(dialog);
    const priorInert = root?.inert;
    if (root) root.inert = true;
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
    )).filter((node) => node.getClientRects().length > 0);
    if (!dialog.contains(document.activeElement)) (focusable()[0] ?? dialog).focus();

    const onKey = (e: KeyboardEvent) => {
      if (dialogStack.at(-1) !== dialog || document.querySelector('[role="menu"]')) return;
      if (e.key === "Escape" && !e.isComposing) {
        e.preventDefault();
        e.stopImmediatePropagation();
        dismiss.current();
      } else if (e.key === "Tab") {
        const controls = focusable();
        const first = controls[0] ?? dialog;
        const last = controls.at(-1) ?? dialog;
        if (!dialog.contains(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      const index = dialogStack.indexOf(dialog);
      if (index >= 0) dialogStack.splice(index, 1);
      if (root) root.inert = priorInert ?? false;
      // The outgoing panel can remain mounted for its exit animation. Restore
      // after React's commit, unless a second dialog has already taken focus.
      queueMicrotask(() => {
        if (!(returnFocus instanceof HTMLElement) || !returnFocus.isConnected) return;
        if (document.activeElement === document.body || dialog.contains(document.activeElement)) {
          returnFocus.focus({ preventScroll: true });
        }
      });
    };
  }, [open, returnFocus]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[9998] flex items-center justify-center p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
          <div
            className="absolute inset-0 bg-[var(--overlay)] backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            role="dialog"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            className="nx-dialog scroll-area elevation-float"
            style={{ maxWidth: width }}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            {title && <div className="nx-dialog-heading">
              <h2 id={titleId} className="text-[14.5px] font-semibold text-text">
                {title}
              </h2>
              {description && (
                <p className="mt-1 text-[12.5px] leading-relaxed text-text-muted">
                  {description}
                </p>
              )}
            </div>}
            {children && <div className={title ? "nx-dialog-body" : undefined}>{children}</div>}
            {footer && (
              <div className="nx-dialog-actions">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** A confirm dialog that defaults to the safe choice. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  destructive,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={destructive ? "danger" : "primary"}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}

// ---------------------------------------------------------------------------
// Switch
// ---------------------------------------------------------------------------

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="nx-switch no-drag"
    >
      <span />
    </button>
  );
}

// ---------------------------------------------------------------------------
// Segmented control
// ---------------------------------------------------------------------------

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "sm",
  label,
}: {
  value: T;
  label?: string;
  options: Array<{ value: T; label: ReactNode; title?: string }>;
  onChange: (value: T) => void;
  size?: "xs" | "sm";
}) {
  const groupId = useId();

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="nx-segmented"
      data-size={size}
      onKeyDown={(e) => {
        const current = options.findIndex((o) => o.value === value);
        let next: number;
        switch (e.key) {
          case "ArrowRight": case "ArrowDown": next = (current + 1) % options.length; break;
          case "ArrowLeft": case "ArrowUp": next = (current + options.length - 1) % options.length; break;
          case "Home": next = 0; break;
          case "End": next = options.length - 1; break;
          default: return;
        }
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
        const nextOption = options[next];
        if (nextOption) onChange(nextOption.value);
      }}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            role="radio"
            aria-checked={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            tabIndex={active || (index === 0 && options.every((entry) => entry.value !== value)) ? 0 : -1}
            className="no-drag"
          >
            {active && (
              <motion.span
                layoutId={`segmented-${groupId}`}
                className="nx-segment-marker"
                transition={{ type: "spring", stiffness: 520, damping: 38 }}
              />
            )}
            <span className="relative z-10">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dropdown menu
// ---------------------------------------------------------------------------

interface MenuContext {
  close: () => void;
}
const MenuCtx = createContext<MenuContext>({ close: () => {} });

export function Menu({
  trigger,
  children,
  align = "start",
  width = 210,
}: {
  trigger: (props: { open: boolean; toggle: () => void }) => ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const position = useFloating(open, anchorRef, menuRef, "bottom", align);

  const close = () => {
    setOpen(false);
    anchorRef.current?.querySelector("button")?.focus({ preventScroll: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    const panel = menuRef.current;
    if (!panel) return;

    const entries = () => Array.from(panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const active = panel.querySelector<HTMLButtonElement>('[aria-checked="true"]');
    (active ?? entries()[0])?.focus({ preventScroll: true });

    const onDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (anchorRef.current?.contains(event.target) || panel.contains(event.target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      const buttons = entries();
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
      let next: number;
      switch (event.key) {
        case "ArrowUp": next = (i - 1 + buttons.length) % buttons.length; break;
        case "ArrowDown": next = (i + 1) % buttons.length; break;
        case "Home": next = 0; break;
        case "End": next = buttons.length - 1; break;
        default: return;
      }
      event.preventDefault();
      event.stopPropagation();
      buttons[next]?.focus();
    };

    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={anchorRef} className="inline-flex shrink-0">
      {trigger({ open, toggle: () => setOpen((v) => !v) })}
      {open && createPortal(
        <MenuCtx.Provider value={{ close }}>
          <div
            ref={menuRef}
            role="menu"
            className="nx-menu scroll-area elevation-3 animate-scale-in"
            style={{ width, ...position }}
          >
            {children}
          </div>
        </MenuCtx.Provider>,
        document.body,
      )}
    </div>
  );
}

export function MenuItem({
  children,
  icon,
  shortcut,
  onSelect,
  danger,
  disabled,
  checked,
}: {
  children: ReactNode;
  icon?: ReactNode;
  shortcut?: string[];
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
}) {
  const { close } = useContext(MenuCtx);

  return (
    <button
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      tabIndex={-1}
      disabled={disabled}
      onClick={() => {
        close();
        onSelect?.();
      }}
      className={clsx(
        "flex w-full items-center gap-2 rounded-[var(--radius-sm)] px-2 py-[5px]",
        "text-left text-[12.5px] transition-colors",
        "disabled:opacity-40 disabled:pointer-events-none",
        danger
          ? "text-[var(--danger)] hover:bg-[color-mix(in_oklch,var(--danger)_12%,transparent)]"
          : "text-text hover:bg-surface-2",
      )}
    >
      {icon && <span className="shrink-0 text-text-muted [&>svg]:size-3.5">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {checked && <span aria-hidden className="text-[var(--accent)]">✓</span>}
      {shortcut && <KeyCombo keys={shortcut} />}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="my-1 h-px bg-border" />;
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <div className="px-2 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-text-faint">
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="nx-empty animate-fade-in scroll-area">
      {icon && (
        <div className="nx-empty-art" aria-hidden>
          {icon}
        </div>
      )}
      <div className="space-y-1">
        <p className="text-[13.5px] font-medium text-text">{title}</p>
        {description && (
          <p className="max-w-[320px] text-[12.5px] leading-relaxed text-text-muted">
            {description}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export function ToastStack({
  toasts,
  onDismiss,
}: {
  toasts: Array<{ id: number; message: string; tone: "info" | "success" | "error" }>;
  onDismiss: (id: number) => void;
}) {
  const tones = {
    info: "border-border bg-surface-3 text-text",
    success:
      "border-[color-mix(in_oklch,var(--success)_35%,transparent)] bg-surface-3 text-text",
    error: "border-[color-mix(in_oklch,var(--danger)_40%,transparent)] bg-surface-3 text-text",
  };

  return createPortal(
    <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed bottom-4 left-1/2 z-[9999] flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.button
            key={toast.id}
            layout
            initial={{ opacity: 0, y: 14, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onDismiss(toast.id)}
            className={clsx(
              "nx-toast pointer-events-auto max-w-[380px] rounded-[var(--radius-lg)] border px-3 py-2",
              "text-[12.5px] elevation-3 text-left",
              tones[toast.tone],
            )}
          >
            <span className="flex items-center gap-2">
              {toast.tone !== "info" && (
                <span
                  className="size-1.5 shrink-0 rounded-full"
                  style={{
                    background:
                      toast.tone === "error" ? "var(--danger)" : "var(--success)",
                  }}
                />
              )}
              {toast.message}
            </span>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function Separator({ className }: { className?: string }) {
  return <div className={clsx("h-px w-full bg-border", className)} />;
}

export function Skeleton({
  className,
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div className={clsx("skeleton rounded-[var(--radius-sm)]", className)} style={style} />;
}

/** Section heading used inside the sidebar and settings. */
export function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <div className="px-2 pb-1 pt-3 text-[10.5px] font-semibold uppercase tracking-wider text-text-faint">
      {children}
    </div>
  );
}
