// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSteadyWhilePressed } from "./use-steady-while-pressed.ts";

let renders = 0;
function Probe({ value }: { value: string }) {
  renders += 1;
  return <p>{useSteadyWhilePressed(value)}</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  renders = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const shown = () => screen.getByRole("paragraph").textContent;
const settle = () => act(() => vi.advanceTimersByTime(1000));

describe("useSteadyWhilePressed", () => {
  it("follows the value while nothing is pressed", () => {
    const view = render(<Probe value="a" />);
    view.rerender(<Probe value="b" />);
    expect(shown()).toBe("b");
  });

  it("keeps the value of the press until its click was delivered, then shows the latest", () => {
    const view = render(<Probe value="a" />);
    fireEvent.pointerDown(document.body, { button: 0 });
    view.rerender(<Probe value="b" />);
    view.rerender(<Probe value="c" />);
    expect(shown()).toBe("a");
    fireEvent.pointerUp(document.body, { button: 0 });
    fireEvent.click(document.body);
    expect(shown()).toBe("a");
    settle();
    expect(shown()).toBe("c");
  });

  it("holds a second press that begins right after the first", () => {
    const view = render(<Probe value="a" />);
    fireEvent.pointerDown(document.body, { button: 0 });
    view.rerender(<Probe value="b" />);
    fireEvent.pointerUp(document.body, { button: 0 });
    fireEvent.pointerDown(document.body, { button: 0 });
    settle();
    expect(shown()).toBe("a");
    fireEvent.pointerUp(document.body, { button: 0 });
    settle();
    expect(shown()).toBe("b");
  });

  it.each(["pointercancel", "contextmenu", "blur"])("lets go when %s ends the press", (name) => {
    const view = render(<Probe value="a" />);
    fireEvent.pointerDown(document.body, { button: 0 });
    view.rerender(<Probe value="b" />);
    act(() => {
      window.dispatchEvent(new Event(name));
    });
    settle();
    expect(shown()).toBe("b");
  });

  it("ignores other buttons, and a press that changed nothing draws nothing again", () => {
    const view = render(<Probe value="a" />);
    fireEvent.pointerDown(document.body, { button: 2 });
    view.rerender(<Probe value="b" />);
    expect(shown()).toBe("b");
    const before = renders;
    fireEvent.pointerDown(document.body, { button: 0 });
    fireEvent.pointerUp(document.body, { button: 0 });
    settle();
    expect(renders).toBe(before);
  });
});
