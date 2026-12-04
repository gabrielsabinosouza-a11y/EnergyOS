"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Loader2 } from "lucide-react";
import { CoinIcon } from "@/components/coin-icon";
import { formatCoins } from "@/lib/format";
import "./price-button.css";

/* ------------------------------------------------------------------ */
/*  PriceButton — one reusable "coin + price" purchase button.         */
/*                                                                     */
/*  Pattern (Loja): a single button per item showing only the coin     */
/*  icon + price (no "Comprar" label, no duplicated price row above).  */
/*  Fixed height, full width, one line (white-space: nowrap), tabular  */
/*  numbers, identical dimensions across every state and section.      */
/*                                                                     */
/*  Clicking a purchasable button opens a small confirmation dialog    */
/*  (item preview, name, price, current balance → balance after        */
/*  purchase, "Confirmar" / "Cancelar"). Purchases happen ONLY after   */
/*  confirmation. ESC closes the confirmation; keyboard accessible;    */
/*  focus-visible ring.                                                */
/* ------------------------------------------------------------------ */

export type PriceButtonState =
  /** Can afford: normal gold button with the price. */
  | "affordable"
  /** Cannot afford: dimmed/desaturated, red-tinted price, not clickable. */
  | "unaffordable"
  /** Owned: compact muted "Possuída" state, not clickable. */
  | "owned"
  /** Equipped: existing "Equipado" chip + "Desquipar" action. */
  | "equipped"
  /** Loading/purchasing: spinner in place of coin, disabled, no layout shift. */
  | "loading";

export interface PriceButtonProps {
  /** Price in coins. */
  price: number;
  /** Current visual + interaction state. */
  state: PriceButtonState;
  /** Called after confirmation for purchases; action for "equipped" (Desquipar). */
  onClick: () => void | Promise<void>;
  /** Item name — used in aria-label, confirmation and notifications. */
  itemName: string;
  /** Current coin balance — shown in the confirmation (balance → after). */
  balance?: number;
  /** Item preview rendered in the confirmation dialog. */
  preview?: ReactNode;
  /** Require a confirmation dialog before `onClick` (default: true). */
  requireConfirmation?: boolean;
  /** Disable interaction (e.g. another purchase is in flight). */
  disabled?: boolean;
  /** Show a spinner in place of content while a non-purchase action runs. */
  loading?: boolean;
  /** Extra class names on the root element. */
  className?: string;
  /** Accessible label override for the confirm button. */
  confirmLabel?: string;
}

export function PriceButton({
  price,
  state,
  onClick,
  itemName,
  balance,
  preview,
  requireConfirmation = true,
  disabled = false,
  loading = false,
  className = "",
  confirmLabel = "Confirmar",
}: PriceButtonProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);

  const isLoading = state === "loading" || pending;
  const safePrice = Number.isFinite(price) ? Math.max(0, Math.round(price)) : 0;
  const ariaLabel = `Comprar ${itemName} por ${safePrice} moedas`;

  const closeConfirm = useCallback(() => setConfirmOpen(false), []);

  // ── Owned: compact muted state, not clickable ────────────────────────
  if (state === "owned") {
    return (
      <span
        className={`price-button price-button--owned ${className}`}
        data-state="owned"
        aria-label={`${itemName}: Possuída`}
        role="status"
      >
        <span className="price-button__icon" aria-hidden="true">
          <Check size={15} strokeWidth={3} />
        </span>
        <span className="price-button__label">Possuída</span>
      </span>
    );
  }

  // ── Equipped: existing "Equipado" chip + "Desquipar" action ──────────
  if (state === "equipped") {
    return (
      <div className={`price-button-equipped ${className}`} data-state="equipped">
        <span className="price-button__equipped-chip">
          <Check size={12} strokeWidth={3} aria-hidden="true" /> Equipado
        </span>
        <button
          type="button"
          className="price-button price-button--ghost"
          onClick={(e) => {
            e.stopPropagation();
            if (disabled || loading) return;
            void onClick();
          }}
          disabled={disabled || loading}
          aria-busy={loading ? true : undefined}
          aria-label={`Desquipar ${itemName}`}
          title="Desquipar"
        >
          {loading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : "Desquipar"}
        </button>
      </div>
    );
  }

  const fire = async () => {
    // Guard against double-clicks / double purchases.
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    try {
      await onClick();
    } catch {
      // The caller surfaces one clear error; never leave a stuck spinner.
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const handleActivate = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || isLoading) return;
    if (state !== "affordable") return;
    if (requireConfirmation) {
      setConfirmOpen(true);
    } else {
      void fire();
    }
  };

  const amountLabel = formatCoins(safePrice);

  return (
    <span className={`price-button-slot ${className}`} data-state={isLoading ? "loading" : state}>
      <button
        type="button"
        className={[
          "price-button",
          state === "unaffordable" ? "price-button--unaffordable" : "",
          isLoading ? "price-button--loading" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        onClick={handleActivate}
        /* Native `disabled` would swallow the hover tooltip, so unaffordable
           uses aria-disabled + a no-op; interaction is blocked in
           handleActivate. */
        disabled={disabled || isLoading}
        aria-disabled={state === "unaffordable" || disabled || isLoading ? true : undefined}
        aria-busy={isLoading ? true : undefined}
        aria-label={ariaLabel}
        title={state === "unaffordable" ? `Faltam ${formatCoins(Math.max(0, safePrice - Math.max(0, Math.round(balance ?? 0))))} moedas` : "Comprar"}
        data-state={isLoading ? "loading" : state}
      >
        <span className="price-button__icon price-button__spinner" aria-hidden="true" style={{ display: isLoading ? undefined : "none" }}>
          <Loader2 size={16} className="animate-spin" />
        </span>
        <span className="price-button__icon" aria-hidden="true" style={{ display: isLoading ? "none" : undefined }}>
          <CoinIcon size={16} />
        </span>
        <span className="price-button__amount">{amountLabel}</span>
      </button>

      {/* Unaffordable notice for screen readers + hover fallback. */}
      {state === "unaffordable" && (
        <span className="sr-only">
          Faltam {formatCoins(Math.max(0, safePrice - Math.max(0, Math.round(balance ?? 0))))} moedas
        </span>
      )}

      <PurchaseConfirmDialog
        open={confirmOpen && !disabled}
        itemName={itemName}
        price={safePrice}
        balance={balance}
        preview={preview}
        pending={pending || isLoading}
        confirmLabel={confirmLabel}
        onClose={closeConfirm}
        onConfirm={async () => {
          closeConfirm();
          await fire();
        }}
      />
    </span>
  );
}

/* ------------------------------------------------------------------ */
/*  Purchase confirmation dialog                                       */
/* ------------------------------------------------------------------ */

function PurchaseConfirmDialog({
  open,
  itemName,
  price,
  balance,
  preview,
  pending,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  open: boolean;
  itemName: string;
  price: number;
  balance?: number;
  preview?: ReactNode;
  pending: boolean;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const submittingRef = useRef(false);

  // Keyboard: ESC closes the confirmation (capture phase so nested modals
  // underneath don't also close); Tab is trapped inside the dialog.
  useEffect(() => {
    if (!open) return;

    previouslyFocusedRef.current = (document.activeElement as HTMLElement) ?? null;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      if (event.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        );
        if (!focusable || focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && (active === first || !dialogRef.current?.contains(active))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    // Initial focus on Cancelar (safe default); Confirmar is reachable by Tab.
    requestAnimationFrame(() => cancelRef.current?.focus());

    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      previouslyFocusedRef.current?.focus?.();
    };
  }, [open, onClose]);

  const handleConfirm = async () => {
    if (submittingRef.current || pending) return;
    submittingRef.current = true;
    try {
      await onConfirm();
    } finally {
      submittingRef.current = false;
    }
  };

  // `open` only becomes true via user interaction (client-side), so
  // `document` is guaranteed to exist here; nothing renders otherwise.
  if (!open || typeof document === "undefined") return null;

  const hasBalance = typeof balance === "number" && Number.isFinite(balance);
  const balanceNow = hasBalance ? Math.max(0, Math.round(balance as number)) : null;
  const balanceAfter = balanceNow === null ? null : Math.max(0, balanceNow - price);

  return createPortal(
    <>
      <div className="purchase-confirm__overlay" onClick={pending ? undefined : onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="purchase-confirm"
        tabIndex={-1}
      >
        <h2 id={titleId} className="purchase-confirm__title">
          Confirmar compra
        </h2>

        <div className="purchase-confirm__item">
          <span className="purchase-confirm__preview" aria-hidden="true">
            {preview ?? <CoinIcon size={28} />}
          </span>
          <span className="purchase-confirm__name">{itemName}</span>
        </div>

        <dl className="purchase-confirm__summary">
          <div className="purchase-confirm__row purchase-confirm__row--price">
            <dt>Preço</dt>
            <dd>
              <CoinIcon size={14} /> {formatCoins(price)} moedas
            </dd>
          </div>
          {balanceNow !== null && (
            <>
              <div className="purchase-confirm__row">
                <dt>Saldo atual</dt>
                <dd>
                  <CoinIcon size={14} /> {formatCoins(balanceNow)}
                </dd>
              </div>
              <div className="purchase-confirm__row purchase-confirm__row--after">
                <dt>Saldo após compra</dt>
                <dd>
                  <CoinIcon size={14} /> {formatCoins(balanceAfter ?? 0)}
                </dd>
              </div>
            </>
          )}
        </dl>

        <div className="purchase-confirm__actions">
          <button
            ref={cancelRef}
            type="button"
            className="purchase-confirm__cancel"
            onClick={onClose}
            disabled={pending}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="purchase-confirm__confirm"
            onClick={() => void handleConfirm()}
            disabled={pending}
            aria-busy={pending ? true : undefined}
          >
            {pending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : confirmLabel}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
export default PriceButton;
