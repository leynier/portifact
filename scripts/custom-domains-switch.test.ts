// Custom domains are switched on in production with Worker secrets (docs/releasing.md, "Custom
// domains"). A value in a deployed configuration would be removed or overridden by the next
// deploy, so none of the three may appear in a `wrangler.jsonc`.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..");
const CONFIGS = [
  "apps/app/wrangler.jsonc",
  "apps/content/wrangler.jsonc",
  "apps/jobs/wrangler.jsonc",
  "apps/data/wrangler.jsonc",
  "apps/admin/wrangler.jsonc",
];
const SECRETS = ["CUSTOM_DOMAINS_ENABLED", "CF_CONTENT_ZONE_ID", "CF_HOSTNAMES_TOKEN"];

export function customDomainSettingsIn(config: string): string[] {
  return SECRETS.filter((name) => config.includes(name));
}

describe("the custom domains switch", () => {
  it("is in no deployed Worker configuration", () => {
    for (const config of CONFIGS) {
      expect(customDomainSettingsIn(readFileSync(join(ROOT, config), "utf8")), config).toEqual([]);
    }
  });

  it("finds each setting in a configuration that holds it", () => {
    expect(
      customDomainSettingsIn(
        `{"vars":{"CUSTOM_DOMAINS_ENABLED":"true","CF_CONTENT_ZONE_ID":"0123"}}`,
      ),
    ).toEqual(["CUSTOM_DOMAINS_ENABLED", "CF_CONTENT_ZONE_ID"]);
    expect(customDomainSettingsIn(`{"vars":{"CONTENT_DOMAIN":"portifact.dev"}}`)).toEqual([]);
  });

  it("keeps the content Worker on every host of its zone", () => {
    const content = readFileSync(join(ROOT, "apps/content/wrangler.jsonc"), "utf8");
    expect(content).toContain('"pattern": "*/*"');
  });
});
