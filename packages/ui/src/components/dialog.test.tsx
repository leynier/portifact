// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../testing/axe.ts";
import { Dialog } from "./dialog.tsx";

afterEach(cleanup);

function Example({ onClose, dismissable = true }: { onClose?: () => void; dismissable?: boolean }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    onClose?.();
    setOpen(false);
  };
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>
        Ask
      </button>
      <Dialog
        open={open}
        labelledBy="ask-title"
        onClose={dismissable ? close : undefined}
        closeLabel="Close"
      >
        <h2 id="ask-title">Save what you enter?</h2>
        <p>Inside</p>
        <button type="button" onClick={() => setOpen(false)}>
          Allow
        </button>
      </Dialog>
    </main>
  );
}

describe("Dialog", () => {
  it("opens as a modal named by its content's heading and gives focus back", async () => {
    render(<Example />);
    const opener = screen.getByRole("button", { name: "Ask" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog", {
      name: "Save what you enter?",
    }) as HTMLDialogElement;
    expect(dialog.open).toBe(true);
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Allow" }));
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("closes from its corner button, Escape and the dimmed page, not inside", () => {
    const onClose = vi.fn();
    render(<Example onClose={onClose} />);
    const open = () => fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    open();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    open();
    screen.getByRole("dialog").dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(2);
    open();
    fireEvent.click(screen.getByText("Inside"));
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("stays open and draws no close button without onClose", () => {
    render(<Example dismissable={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    const dialog = screen.getByRole("dialog") as HTMLDialogElement;
    expect(within(dialog).queryByRole("button", { name: "Close" })).toBeNull();
    const cancel = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    fireEvent.click(dialog);
    expect(dialog.open).toBe(true);
  });
});
