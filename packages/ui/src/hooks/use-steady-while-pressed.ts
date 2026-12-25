import { useEffect, useReducer, useRef } from "react";

/**
 * How long after a release the held value stays: the click follows `pointerup`, and on a touch
 * screen it may come in a later task.
 */
const CLICK_GRACE_MS = 50;

/**
 * The latest value, except while the pointer is pressed: then the one drawn when the press began,
 * until its click is delivered. A browser sends a click only when the press and the release land on
 * the same control, so content that arrives above a control in between (a link that appears once the
 * account is loaded, a hint once the page is connected) moves it away and the click is lost. Use it
 * for whatever decides the layout above or beside controls and changes by itself.
 */
export function useSteadyWhilePressed<T>(value: T): T {
  const held = useRef(value);
  const pressed = useRef(false);
  /** Whether a render during the press asked for something else than what it got. */
  const behind = useRef(false);
  const [, refresh] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      pressed.current = false;
      if (!behind.current) return;
      behind.current = false;
      refresh();
    };
    const press = (event: PointerEvent) => {
      if (event.button !== 0) return;
      clearTimeout(timer);
      pressed.current = true;
    };
    const release = () => {
      clearTimeout(timer);
      timer = setTimeout(end, CLICK_GRACE_MS);
    };
    // A scroll, a drag, a context menu or another window ends a press without a `pointerup`.
    const ends = ["pointerup", "pointercancel", "contextmenu", "blur"] as const;
    window.addEventListener("pointerdown", press, true);
    for (const name of ends) window.addEventListener(name, release, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pointerdown", press, true);
      for (const name of ends) window.removeEventListener(name, release, true);
    };
  }, []);

  if (!pressed.current) held.current = value;
  else if (!Object.is(held.current, value)) behind.current = true;
  return held.current;
}
