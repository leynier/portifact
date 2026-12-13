// The admin panel's shell (decision 0030): English only, metadata only; actions run the operator
// tool's commands. The sidebar is the dashboard's: the Portifact wordmark (with "Admin"), the
// theme and the signed-in account, whose sign-out is Cloudflare Access's own logout.
import { AdminWhoAmI } from "@portifact/contracts/admin";
import {
  AppShell,
  type AppShellNavItem,
  SidebarAccount,
  ThemedImage,
  ThemeSwitcher,
  useSidebarCollapsed,
} from "@portifact/ui";
import {
  Boxes,
  Building2,
  Gauge,
  LayoutDashboard,
  ScrollText,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useEffect, useState } from "react";
import symbol from "../../../../assets/brand/symbol.svg";
import symbolDark from "../../../../assets/brand/symbol-dark.svg";
import wordmark from "../../../../assets/brand/wordmark.svg";
import wordmarkDark from "../../../../assets/brand/wordmark-dark.svg";
import { getJson } from "./api.ts";
import { useLoad } from "./parts.tsx";
import { Link, RouterProvider, usePath } from "./router.tsx";
import { ArtifactScreen, ArtifactsScreen } from "./screens/artifacts.tsx";
import { HomeScreen } from "./screens/home.tsx";
import { LogScreen } from "./screens/log.tsx";
import { ModerationScreen, ReportScreen } from "./screens/moderation.tsx";
import { OperationsScreen } from "./screens/operations.tsx";
import { UserScreen, UsersScreen } from "./screens/users.tsx";
import { WorkspaceScreen, WorkspacesScreen } from "./screens/workspaces.tsx";
import { SessionScreen, SignedInScreen } from "./session.tsx";
import { ACCESS_LOGOUT, SIGNED_IN_PATH } from "./sign-in.ts";

const SECTIONS = [
  { key: "home", label: "Overview", to: "/", icon: <LayoutDashboard className="size-4" /> },
  { key: "users", label: "Users", to: "/users", icon: <Users className="size-4" /> },
  {
    key: "workspaces",
    label: "Workspaces",
    to: "/workspaces",
    icon: <Building2 className="size-4" />,
  },
  { key: "artifacts", label: "Artifacts", to: "/artifacts", icon: <Boxes className="size-4" /> },
  {
    key: "moderation",
    label: "Moderation",
    to: "/moderation",
    icon: <ShieldAlert className="size-4" />,
  },
  { key: "operations", label: "Operations", to: "/operations", icon: <Gauge className="size-4" /> },
  { key: "log", label: "Admin log", to: "/log", icon: <ScrollText className="size-4" /> },
];

const navigation: AppShellNavItem[] = SECTIONS.map((section) => ({
  key: section.key,
  label: section.label,
  icon: section.icon,
  render: ({ className, children }) => (
    <Link to={section.to} section={section.to} className={className}>
      {children}
    </Link>
  ),
}));

/** The screen a path names, or null for none. */
export function screenFor(path: string) {
  const [, section, id, extra, more] = path.split("/");
  const key = id ? decodeURIComponent(id) : undefined;
  if (more !== undefined) return null;
  switch (section) {
    case "":
      return key === undefined ? <HomeScreen /> : null;
    case "users":
      return key === undefined ? <UsersScreen /> : extra ? null : <UserScreen id={key} />;
    case "workspaces":
      return key === undefined ? <WorkspacesScreen /> : extra ? null : <WorkspaceScreen id={key} />;
    case "artifacts":
      return key === undefined ? <ArtifactsScreen /> : extra ? null : <ArtifactScreen id={key} />;
    case "moderation":
      if (key === undefined) return <ModerationScreen />;
      return key === "reports" && extra ? <ReportScreen id={decodeURIComponent(extra)} /> : null;
    case "operations":
      return key === undefined ? <OperationsScreen /> : null;
    case "log":
      return key === undefined ? <LogScreen /> : null;
    case "session":
      return key === undefined ? <SessionScreen /> : null;
    default:
      return null;
  }
}

const TITLES: Record<string, [list: string, detail: string]> = {
  "": ["Overview", "Overview"],
  users: ["Users", "Account"],
  workspaces: ["Workspaces", "Workspace"],
  artifacts: ["Artifacts", "Artifact"],
  moderation: ["Moderation", "Report"],
  operations: ["Operations", "Operations"],
  log: ["Admin log", "Admin log"],
  session: ["Your session", "Your session"],
};

/**
 * The browser tab's title for a path. Detail pages say what they are, never which: the title
 * goes into the browser's history, where an email or a name has no place.
 */
export function titleFor(path: string): string {
  const [, section = "", id] = path.split("/");
  const names = screenFor(path) === null ? undefined : TITLES[section];
  const name = names ? (id ? names[1] : names[0]) : "Page not found";
  return `${name}: Portifact admin`;
}

function Screens() {
  const path = usePath();
  const screen = screenFor(path);
  useEffect(() => {
    document.title = titleFor(path);
  }, [path]);
  return (
    // Keyed by path, so a new page starts with fresh state.
    <div key={path}>
      {screen ?? (
        <>
          <h1 className="text-2xl font-semibold">Page not found</h1>
          <p className="mt-2 text-sm text-text-muted">
            <Link to="/">Back to the overview</Link>
          </p>
        </>
      )}
    </div>
  );
}

const THEME_LABELS = { system: "System", light: "Light", dark: "Dark" } as const;

/** The theme choice, as the dashboard's sidebar shows it (stacked in the collapsed rail). */
function Theme() {
  const collapsed = useSidebarCollapsed();
  return (
    <div className={collapsed ? "flex justify-center" : "flex"}>
      <ThemeSwitcher
        legend="Theme"
        labels={THEME_LABELS}
        compact
        orientation={collapsed ? "vertical" : "horizontal"}
      />
    </div>
  );
}

function Account() {
  const me = useLoad("me", () => getJson("/api/me", AdminWhoAmI));
  const [signingOut, setSigningOut] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <Theme />
      {me.state === "done" ? (
        <SidebarAccount
          name=""
          email={me.value.email}
          profileLabel="Your session"
          renderProfileLink={(props) => <Link to="/session" section="/session" {...props} />}
          signOutLabel="Sign out of Cloudflare Access"
          signingOut={signingOut}
          onSignOut={() => {
            setSigningOut(true);
            window.location.assign(ACCESS_LOGOUT);
          }}
        />
      ) : (
        <span className="px-1.5 text-sm text-text-muted">Signed in with Cloudflare Access</span>
      )}
    </div>
  );
}

/** The wordmark and "Admin", so the panel reads as Portifact's own and never as the app. */
function Brand() {
  return (
    <Link
      to="/"
      aria-label="Portifact admin, overview"
      className="flex items-center gap-2 no-underline"
    >
      <ThemedImage
        src={wordmark}
        darkSrc={wordmarkDark}
        alt=""
        width={148}
        height={40}
        className="h-7 w-auto"
      />
      <span className="rounded-xs bg-text px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-canvas">
        Admin
      </span>
    </Link>
  );
}

export function App() {
  // The sign-in popup's landing page stands alone, without the shell.
  if (window.location.pathname === SIGNED_IN_PATH) return <SignedInScreen />;
  return (
    <RouterProvider>
      <AppShell
        labels={{
          skipLink: "Skip to content",
          navigation: "Admin",
          openNavigation: "Open the navigation",
          closeNavigation: "Close the navigation",
          collapseSidebar: "Collapse the sidebar",
          expandSidebar: "Expand the sidebar",
          resizeSidebar: "Resize the sidebar",
        }}
        brand={<Brand />}
        compactBrand={
          <Link to="/" aria-label="Portifact admin, overview" className="no-underline">
            <ThemedImage
              src={symbol}
              darkSrc={symbolDark}
              alt=""
              width={32}
              height={32}
              className="size-8"
            />
          </Link>
        }
        navigation={navigation}
        account={<Account />}
        storageKey="portifact.admin.sidebar"
      >
        <Screens />
      </AppShell>
    </RouterProvider>
  );
}
