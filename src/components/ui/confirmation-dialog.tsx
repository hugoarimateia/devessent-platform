"use client";

import * as React from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Button } from "./button";

interface ConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "primary";
  isLoading?: boolean;
}

export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "danger",
  isLoading = false,
}: ConfirmationDialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = React.useRef(false);
  const titleId = React.useId();
  const descId = React.useId();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      dialog.returnValue = "";
    }
  }, [open]);

  const isPointerOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const d = dialogRef.current;
    if (!d) return false;
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      {...({ closedby: isLoading ? "none" : "any" } as Record<string, string>)}
      onCancel={(e) => {
        if (isLoading) e.preventDefault();
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        onClose();
      }}
      onPointerDown={(e) => {
        if (!isLoading && !("closedBy" in HTMLDialogElement.prototype)) {
          pressedOutsideRef.current = isPointerOutside(e);
        }
      }}
      onPointerUp={(e) => {
        if (
          !isLoading &&
          !("closedBy" in HTMLDialogElement.prototype) &&
          pressedOutsideRef.current &&
          isPointerOutside(e)
        ) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-2xl p-0 shadow-elevated bg-surface-elevated text-foreground border border-surface-border backdrop:bg-black/60"
    >
      <div className="p-6 space-y-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              variant === "danger"
                ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20"
                : "bg-accent/10 text-accent border-accent/20"
            }`}
          >
            {variant === "danger" ? (
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5" aria-hidden="true" />
            )}
          </div>

          <div className="space-y-1">
            <h2 id={titleId} className="text-base font-bold text-foreground">
              {title}
            </h2>
            <p id={descId} className="text-xs sm:text-sm text-foreground-muted leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-surface-border">
          <Button
            type="button"
            variant="outline"
            size="sm"
            autoFocus
            onClick={onClose}
            disabled={isLoading}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant === "danger" ? "danger" : "primary"}
            size="sm"
            onClick={onConfirm}
            isLoading={isLoading}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

