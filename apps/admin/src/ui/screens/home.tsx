import { AdminHome } from "@portifact/contracts/admin";
import { DetailList, PageHeader, Panel } from "@portifact/ui";
import { getJson } from "../api.ts";
import { bytes, count, date } from "../format.ts";
import { Loader, useLoad } from "../parts.tsx";
import { BudgetPanel } from "./operations.tsx";

export function HomeScreen() {
  const loaded = useLoad("home", () => getJson("/api/home", AdminHome));
  return (
    <>
      <PageHeader title="Overview" description="Totals across every region." />
      <Loader loaded={loaded} label="the overview">
        {(home) => (
          <div className="flex flex-col gap-6">
            <Panel title="Totals">
              <DetailList
                framed={false}
                items={[
                  { term: "Accounts", detail: count(home.accounts) },
                  { term: "Workspaces", detail: count(home.workspaces) },
                  { term: "Active artifacts", detail: count(home.activeArtifacts) },
                  { term: "Storage", detail: bytes(home.storedBytes) },
                  {
                    term: "Traffic this month",
                    detail: `${count(home.traffic.requests)} requests, ${bytes(home.traffic.bytes)} (since ${date(home.traffic.cycleStart)})`,
                  },
                ]}
              />
            </Panel>
            <Panel title="By region">
              <DetailList
                framed={false}
                items={home.regions.map((region) => ({
                  term: region.region,
                  detail: `${count(region.activeArtifacts)} active artifacts, ${bytes(region.storedBytes)} stored, ${count(region.requests)} requests this month`,
                }))}
              />
            </Panel>
            <BudgetPanel budget={home.budget} />
          </div>
        )}
      </Loader>
    </>
  );
}
