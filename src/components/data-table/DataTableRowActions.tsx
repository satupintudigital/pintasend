"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CircleNotch, DotsThree } from "@phosphor-icons/react";
import { Button } from "@/components/ui/Button";
import { HoldToDeleteButton } from "@/components/ui/HoldToDeleteButton";

export type DataTableRowActionTone = "default" | "accent" | "warning" | "danger";

export interface DataTableRowAction {
  /** Visible label in the overflow menu and tooltip. */
  label: string;
  /** Accessible name. Defaults to label. */
  ariaLabel?: string;
  icon?: ReactNode;
  onClick?: () => void | Promise<void>;
  /** Render the action as a link instead of a button. */
  href?: string;
  hrefTarget?: string;
  tone?: DataTableRowActionTone;
  disabled?: boolean;
  loading?: boolean;
  hidden?: boolean;
  /** Always place this action in the overflow menu, never inline. */
  overflowOnly?: boolean;
  /** Inline/menu action requires a hold-to-confirm press (safe delete). */
  holdToConfirm?: boolean;
}

export interface DataTableRowActionsProps {
  actions: DataTableRowAction[];
  /** Maximum inline buttons before overflow. Default 3. */
  maxPrimary?: number;
  /** Accessible label for the overflow trigger. */
  menuLabel?: string;
  className?: string;
}

const INLINE_TONE: Record<DataTableRowActionTone, string> = {
  default: "text-fg-muted hover:bg-surface-2 hover:text-fg",
  accent: "text-accent hover:bg-accent/10 hover:text-accent-bright",
  warning: "text-amber-800 hover:bg-amber-50 hover:text-amber-900",
  danger: "text-rose-700 hover:bg-rose-50 hover:text-rose-800",
};

const MENU_TONE: Record<DataTableRowActionTone, string> = {
  default: "text-fg hover:bg-surface-2",
  accent: "text-fg hover:bg-surface-2",
  warning: "text-amber-800 hover:bg-amber-50",
  danger: "text-rose-700 hover:bg-rose-50",
};

const MENU_WIDTH_PX = 208;
const GAP_PX = 6;
const VIEWPORT_MARGIN_PX = 8;

function actionLabel(action: DataTableRowAction): string {
  return action.ariaLabel ?? action.label;
}

/**
 * Reusable row actions cell for every DataTable:
 * - up to `maxPrimary` (default 3) primary actions render as compact buttons;
 * - the rest collapse into a "..." overflow menu portaled above the table;
 * - destructive actions marked `holdToConfirm` keep the hold-to-delete guard.
 */
export function DataTableRowActions({
  actions,
  maxPrimary = 3,
  menuLabel = "Aksi lainnya",
  className = "",
}: DataTableRowActionsProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visible = actions.filter((action) => !action.hidden);
  const primary = visible.filter((action) => !action.overflowOnly).slice(0, maxPrimary);
  const overflow = visible.filter((action) => !primary.includes(action));

  const closeMenu = useCallback(() => {
    setOpen(false);
    setCoords(null);
  }, []);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menu = menuRef.current;
    const menuHeight = menu ? menu.getBoundingClientRect().height : 0;

    let top = rect.bottom + GAP_PX;
    if (menuHeight > 0 && top + menuHeight > window.innerHeight - VIEWPORT_MARGIN_PX) {
      top = Math.max(VIEWPORT_MARGIN_PX, rect.top - menuHeight - GAP_PX);
    }
    const right = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(window.innerWidth - rect.right, window.innerWidth - MENU_WIDTH_PX - VIEWPORT_MARGIN_PX),
    );
    setCoords({ top, right });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    function handleScrollOrResize() {
      setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open]);

  if (visible.length === 0) return null;

  function handleToggleMenu() {
    if (open) {
      closeMenu();
      return;
    }
    updatePosition();
    setOpen(true);
  }

  function renderInline(action: DataTableRowAction, index: number) {
    const label = actionLabel(action);
    const tone = action.tone ?? "default";
    const hasIcon = Boolean(action.icon);
    const size = hasIcon ? "iconSm" : "sm";

    const content = (
      <>
        {action.icon}
        {!hasIcon ? action.label : null}
      </>
    );

    if (action.href) {
      return (
        <a
          key={`${action.label}-${index}`}
          href={action.href}
          target={action.hrefTarget}
          rel={action.hrefTarget === "_blank" ? "noreferrer" : undefined}
          aria-label={label}
          title={action.label}
          className={`inline-flex h-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 focus-visible:ring-offset-2 ${
            hasIcon ? "w-8" : "gap-1.5 px-2.5"
          } ${INLINE_TONE[tone]}`}
        >
          {content}
        </a>
      );
    }

    if (action.holdToConfirm) {
      return (
        <HoldToDeleteButton
          key={`${action.label}-${index}`}
          label={label}
          onDelete={action.onClick ?? (() => undefined)}
          disabled={action.disabled}
          variant="ghost"
          size={size}
          className={INLINE_TONE[tone]}
        >
          {content}
        </HoldToDeleteButton>
      );
    }

    return (
      <Button
        key={`${action.label}-${index}`}
        variant="ghost"
        size={size}
        aria-label={label}
        title={action.label}
        disabled={action.disabled}
        loading={action.loading}
        className={INLINE_TONE[tone]}
        onClick={() => {
          if (action.onClick) void action.onClick();
        }}
      >
        {content}
      </Button>
    );
  }

  function renderMenuItem(action: DataTableRowAction, index: number) {
    const label = actionLabel(action);
    const tone = action.tone ?? "default";
    const itemTone = MENU_TONE[tone];
    const key = `${action.label}-${index}`;

    if (action.holdToConfirm) {
      return (
        <div
          key={key}
          className="w-full [&>button]:w-full [&>button]:justify-start [&>button]:rounded-xl [&>button]:px-3 [&>button]:py-2 [&>button]:font-medium"
        >
          <HoldToDeleteButton
            variant="ghost"
            size="sm"
            label={label}
            disabled={action.disabled}
            onDelete={async () => {
              try {
                await action.onClick?.();
              } finally {
                closeMenu();
              }
            }}
            className={itemTone}
          >
            {action.icon}
            <span>{action.label}</span>
          </HoldToDeleteButton>
        </div>
      );
    }

    if (action.href) {
      return (
        <a
          key={key}
          role="menuitem"
          href={action.href}
          target={action.hrefTarget}
          rel={action.hrefTarget === "_blank" ? "noreferrer" : undefined}
          onClick={closeMenu}
          className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 ${itemTone}`}
        >
          {action.icon}
          <span className="truncate">{action.label}</span>
        </a>
      );
    }

    return (
      <button
        key={key}
        type="button"
        role="menuitem"
        disabled={action.disabled}
        onClick={() => {
          closeMenu();
          if (action.onClick) void action.onClick();
        }}
        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/35 disabled:cursor-not-allowed disabled:opacity-50 ${itemTone}`}
      >
        {action.loading ? (
          <CircleNotch size={14} weight="bold" className="shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          action.icon
        )}
        <span className="truncate">{action.label}</span>
      </button>
    );
  }

  return (
    <div className={`flex items-center justify-end gap-0.5 whitespace-nowrap ${className}`}>
      {primary.map((action, index) => renderInline(action, index))}

      {overflow.length > 0 ? (
        <>
          <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-line" />
          <Button
            ref={triggerRef}
            variant="ghost"
            size="iconSm"
            aria-label={menuLabel}
            aria-haspopup="menu"
            aria-expanded={open}
            title={menuLabel}
            onClick={handleToggleMenu}
            className={`text-fg-muted hover:bg-surface-2 hover:text-fg ${open ? "bg-surface-2 text-fg" : ""}`}
          >
            <DotsThree size={18} weight="bold" aria-hidden="true" />
          </Button>

          {open && typeof document !== "undefined"
            ? createPortal(
                <div
                  ref={menuRef}
                  role="menu"
                  aria-label={menuLabel}
                  style={{
                    position: "fixed",
                    top: coords ? `${coords.top}px` : "-9999px",
                    right: `${coords?.right ?? VIEWPORT_MARGIN_PX}px`,
                    width: `${MENU_WIDTH_PX}px`,
                    visibility: coords ? "visible" : "hidden",
                  }}
                  className="z-[90] rounded-2xl border border-line bg-surface p-1.5 shadow-xl"
                >
                  <div className="max-h-72 space-y-0.5 overflow-y-auto">
                    {overflow.map((action, index) => renderMenuItem(action, index))}
                  </div>
                </div>,
                document.body,
              )
            : null}
        </>
      ) : null}
    </div>
  );
}
