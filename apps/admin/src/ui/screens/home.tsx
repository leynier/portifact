import { AdminHome } from "@portifact/contracts/admin";
import {
  buttonClasses,
  PageHeader,
  Panel,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableRowHeader,
} from "@portifact/ui";
import { getJson } from "../api.ts";
import { bytes, count, date } from "../format.ts";
import { Columns, Loader, Stack, useLoad } from "../parts.tsx";
import { Link } from "../router.tsx";
import { BudgetPanel } from "./operations.tsx";

export function HomeScreen() {
  const loaded = useLoad("home", () => getJson("/api/home", AdminHome));
  return (
    <>
      <PageHeader
        title="Overview"
        description="Track usage across regions and check how this month’s projected cost affects the service."
        actions={
          <>
            <Link to="/moderation" className={buttonClasses()}>
              Review reports
            </Link>
            <Link to="/operations" className={buttonClasses({ intent: "primary" })}>
              View operations
            </Link>
          </>
        }
      />
      <Loader loaded={loaded} label="the overview">
        {(home) => {
          const since = `Since ${date(home.traffic.cycleStart)}`;
          return (
            <Stack>
              <StatGrid
                columns={6}
                items={[
                  { label: "Accounts", value: count(home.accounts) },
                  { label: "Workspaces", value: count(home.workspaces) },
                  { label: "Active artifacts", value: count(home.activeArtifacts) },
                  { label: "Storage", value: bytes(home.storedBytes) },
                  {
                    label: "Requests this month",
                    value: count(home.traffic.requests),
                    detail: since,
                  },
                  { label: "Traffic this month", value: bytes(home.traffic.bytes), detail: since },
                ]}
              />
              <Columns>
                <Panel
                  title="By region"
                  description="Current storage and active artifacts, alongside requests and traffic this month."
                  flush
                >
                  <Table caption="Totals by region" variant="flush" stacked>
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Region</TableHeaderCell>
                        <TableHeaderCell>Active artifacts</TableHeaderCell>
                        <TableHeaderCell>Storage</TableHeaderCell>
                        <TableHeaderCell>Requests</TableHeaderCell>
                        <TableHeaderCell>Traffic</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {home.regions.map((region) => (
                        <TableRow key={region.region}>
                          <TableRowHeader>{region.region}</TableRowHeader>
                          <TableCell label="Active artifacts">
                            <span className="tabular-nums">{count(region.activeArtifacts)}</span>
                          </TableCell>
                          <TableCell label="Storage">
                            <span className="tabular-nums">{bytes(region.storedBytes)}</span>
                          </TableCell>
                          <TableCell label="Requests">
                            <span className="tabular-nums">{count(region.requests)}</span>
                          </TableCell>
                          <TableCell label="Traffic">
                            <span className="tabular-nums">{bytes(region.bytes)}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Panel>
                <BudgetPanel budget={home.budget} />
              </Columns>
            </Stack>
          );
        }}
      </Loader>
    </>
  );
}
