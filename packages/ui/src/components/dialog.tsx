import { X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { Button } from "./button.tsx";

export interface DialogProps {
  open: boolean;
  /** The ID of the heading inside `children` that names the dialog. */
  labelledBy: string;
  /**
   * Escape, a press on the dimmed page and the close button call it. Leave it out while the
   * dialog must stay, such as while its action runs: then nothing closes it and no close button
   * is drawn.
   */
  onClose?: (() => void) | undefined;
  /** Accessible name of the close button in the corner, drawn only with `onClose`. */
  closeLabel?: string | undefined;
  children: ReactNode;
}

/**
 * A modal popup whose content brings its own heading and actions, such as a consent control: a
 * native `dialog` with `showModal()`, so the rest of the page (frames included) is inert, and
 * focus goes back to the control that opened it. It rises from the bottom edge on phones and is
 * centered on wider screens, like `Sheet`. Native instead of a Radix primitive because Radix's
 * scroll lock injects inline `<style>` elements, which the dashboard's CSP refuses.
 */
export function Dialog({ open, labelledBy, onClose, closeLabel, children }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = dialog.ownerDocument.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (open) return;
    const target = opener.current;
    opener.current = null;
    if (target instanceof HTMLElement && target.isConnected) target.focus();
  }, [open]);

  return (
    // A press on the dimmed page closes it; Escape does the same through the cancel event.
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard closes it with Escape
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        // Escape: let the owner decide, so `open` stays the single source of truth.
        event.preventDefault();
        onClose?.();
      }}
      onClick={(event) => {
        // A press on the backdrop lands on the dialog itself, outside its content.
        if (event.target === event.currentTarget) onClose?.();
      }}
      className="mx-0 mt-auto mb-0 max-h-full w-full max-w-none overflow-y-auto rounded-t-lg border border-border bg-surface-raised p-0 text-text shadow-float backdrop:bg-surface-inverse/50 open:motion-safe:animate-fade sm:m-auto sm:max-w-lg sm:rounded-lg"
    >
      <div className="relative p-5">
        {onClose && closeLabel ? (
          <div className="absolute top-3 right-3">
            <Button
              intent="ghost"
              size="sm"
              aria-label={closeLabel}
              title={closeLabel}
              icon={<X className="size-4" />}
              onClick={onClose}
            />
          </div>
        ) : null}
        {children}
      </div>
    </dialog>
  );
}
