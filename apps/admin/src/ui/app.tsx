// The admin panel's shell (decision 0030): English only, metadata only; actions run the operator tool's commands. Signing out
// is Cloudflare Access's own logout.
import { AdminWhoAmI } from "@portifact/contracts/admin";
import { AppShell, type AppShellNavItem } from "@portifact/ui";
import {
  Boxes,
  Building2,
  Gauge,
  LayoutDashboard,
  ScrollText,
  ShieldAlert,
  Users,
} from "lucide-react";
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
    default:
      return null;
  }
}

function Screens() {
  const path = usePath();
  const screen = screenFor(path);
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

function Account() {
  const me = useLoad("me", () => getJson("/api/me", AdminWhoAmI));
  return (
    <div className="flex flex-col gap-2 px-2.5 text-sm">
      <span className="truncate text-text-muted">
        {me.state === "done" ? me.value.email : "Signed in with Cloudflare Access"}
      </span>
      <a href="/cdn-cgi/access/logout">Sign out</a>
    </div>
  );
}

export function App() {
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
        brand={
          <Link to="/" className="font-semibold text-text no-underline">
            Portifact admin
          </Link>
        }
        compactBrand={
          <Link
            to="/"
            className="font-semibold text-text no-underline"
            aria-label="Portifact admin"
          >
            P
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
