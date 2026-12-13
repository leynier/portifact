// The panel's few routes, without a router library: the path is the state, links push it, and
// the browser's back and forward buttons restore it.
import {
  type AnchorHTMLAttributes,
  createContext,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

const Path = createContext<{ path: string; navigate(to: string): void }>({
  path: "/",
  navigate: () => {},
});

const here = () => `${window.location.pathname}${window.location.search}`;

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(here);
  useEffect(() => {
    const onPop = () => setPath(here());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const navigate = (to: string) => {
    window.history.pushState(null, "", to);
    setPath(to);
    window.scrollTo?.(0, 0);
  };
  // A new page moves focus to the content, so the keyboard and screen readers start there, as
  // after a full page load; a change of the query alone (a filter) leaves focus where it is.
  const page = pathOf(path);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [page]);
  return <Path.Provider value={{ path, navigate }}>{children}</Path.Provider>;
}

/** The current page's path, without its query. */
export function usePath(): string {
  return pathOf(useContext(Path).path);
}

/** The current page's query parameters, such as a list's filters. */
export function useSearch(): URLSearchParams {
  const path = useContext(Path).path;
  const at = path.indexOf("?");
  return new URLSearchParams(at === -1 ? "" : path.slice(at));
}

/** Changes the page in place. */
export function useNavigate(): (to: string) => void {
  return useContext(Path).navigate;
}

const pathOf = (path: string) => path.split("?")[0] ?? path;

/** Whether `path` is `section` or a page under it. */
export function within(path: string, section: string): boolean {
  return section === "/" ? path === "/" : path === section || path.startsWith(`${section}/`);
}

export interface LinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> {
  to: string;
  /** Marks the link as the current page while the path is under `section`. */
  section?: string;
}

/** A link that changes the page in place; a modified click opens a new tab as usual. */
export function Link({ to, section, children, ...rest }: LinkProps) {
  const { path, navigate } = useContext(Path);
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(to);
  };
  const current = section !== undefined && within(pathOf(path), section) ? "page" : undefined;
  return (
    <a {...rest} href={to} aria-current={current} onClick={onClick}>
      {children}
    </a>
  );
}
