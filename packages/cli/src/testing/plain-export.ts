// What `portifact export` must write for a personal space, built the slowest and plainest way: one
// request after another, everything in memory, nothing shared with the command but the contracts.
// The tests hold the command's folder to it byte by byte, however the command orders its work.
import { createHash } from "node:crypto";
import {
  AccessLogView,
  AccessPolicyView,
  AnnotationExport,
  AnnotationHistoryPage,
  ApprovalReviewView,
  ArtifactList,
  ArtifactRecords,
  ArtifactStatsView,
  ArtifactSummary,
  AttachmentLink,
  ChangeItemList,
  type ExportedFile,
  ExportManifest,
  ShareLinkList,
  SpaceRecords,
  VersionDownload,
  VersionList,
  WebhookList,
} from "@portifact/contracts";
import { statsWindows } from "@portifact/domain";
import type { z } from "zod";

type Skipped = { skipped: string };
type Page = { nextCursor: string | null };
const isSkipped = (part: object): part is Skipped => "skipped" in part;
const json = (value: unknown) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
const lines = (entries: unknown[]) =>
  Buffer.from(entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
const EXTENSIONS: Record<string, string> = { "image/png": ".png", "text/plain": ".txt" };

/** Every file of the folder, by its path; every date the command writes is `now`. */
export async function plainExport(
  origin: string,
  token: string,
  now: number,
): Promise<Map<string, Buffer>> {
  const files = new Map<string, Buffer>();
  const exportedAt = new Date(now).toISOString();
  const headers = { authorization: `Bearer ${token}` };

  async function get<T>(path: string, schema: z.ZodType<T>): Promise<T | Skipped> {
    const response = await fetch(`${origin}/api/v1${path}`, { headers });
    const body = await response.json();
    if (response.ok) return schema.parse(body);
    const { code } = (body as { error: { code: string } }).error;
    return { skipped: code === "capacity_unavailable" ? "unavailable" : code };
  }
  async function must<T extends object>(path: string, schema: z.ZodType<T>): Promise<T> {
    const answer = await get(path, schema);
    if (isSkipped(answer)) throw new Error(`${path}: ${answer.skipped}`);
    return answer;
  }
  async function pages<T extends Page & object, I>(
    path: string,
    limit: number,
    schema: z.ZodType<T>,
    items: (page: T) => I[],
  ): Promise<I[] | Skipped> {
    const all: I[] = [];
    for (let cursor: string | null = ""; cursor !== null; ) {
      const page: T | Skipped = await get(
        `${path}?limit=${limit}${cursor && `&cursor=${encodeURIComponent(cursor)}`}`,
        schema,
      );
      if (isSkipped(page)) return page;
      all.push(...items(page));
      cursor = page.nextCursor;
    }
    return all;
  }
  async function download(url: string, sha256: string): Promise<Buffer> {
    const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
    if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Error(url);
    return bytes;
  }
  const present = <T>(part: T[] | Skipped): T[] => (isSkipped(part) ? [] : part);

  const forecast = await fetch(`${origin}/api/v1/grace-forecast`, { headers });
  const { ownerId } = (await forecast.json()) as { ownerId: string };
  files.set(".portifact-export", Buffer.from(`${JSON.stringify({ ownerId })}\n`));

  const artifacts: unknown[] = [];
  const everyFile: ExportedFile[] = [];
  let versionCount = 0;
  for (const { id, name } of present(
    await pages("/artifacts", 100, ArtifactList, (p) => p.items),
  )) {
    const root = `artifacts/${id}`;
    const at = `/artifacts/${id}`;
    const versions: unknown[] = [];
    for (const version of present(
      await pages(`${at}/versions`, 100, VersionList, (p) => p.items),
    )) {
      const folder = `${root}/v${version.number}`;
      const listed: ExportedFile[] = [];
      for (const kind of ["published", "source"] as const) {
        const { files: links } = await must(
          `${at}/versions/${version.id}/download?kind=${kind}`,
          VersionDownload,
        );
        for (const { path, size, sha256, url } of links) {
          files.set(`${folder}/${kind}/${path}`, await download(url, sha256));
          listed.push({ kind, path, size, sha256 });
        }
      }
      const { id: versionId, number, current } = version;
      versions.push({ id: versionId, number, current, folder, files: listed });
      everyFile.push(...listed);
      versionCount += 1;
    }

    const log = await pages(`${at}/access-log`, 100, AccessLogView, (p) => p.entries);
    if (!isSkipped(log)) files.set(`${root}/access-log.jsonl`, lines(log));

    const stats = await get(`${at}/stats`, ArtifactStatsView);
    const days = new Map<string, unknown>();
    if (!isSkipped(stats)) {
      for (const { from, to } of statsWindows(stats.to, stats.retentionDays)) {
        const part = await must(`${at}/stats?from=${from}&to=${to}`, ArtifactStatsView);
        for (const day of part.days) days.set(day.date, day);
      }
    }
    const dates = [...days.keys()].sort();
    const every = await get(`${at}/annotations/export?format=json&version=all`, AnnotationExport);
    const comments =
      isSkipped(every) && every.skipped === "forbidden"
        ? await get(`${at}/annotations/export?format=json&version=current`, AnnotationExport)
        : every;
    const changes = await pages(`${at}/changes`, 100, ChangeItemList, (p) => p.items);
    const history = `${at}/annotations/history`;
    files.set(
      `${root}/records.json`,
      json(
        ArtifactRecords.parse({
          format: 1,
          kind: "artifact",
          exportedAt,
          artifact: await must(at, ArtifactSummary),
          access: await get(`${at}/access`, AccessPolicyView),
          shareLinks: await get(`${at}/share-links`, ShareLinkList),
          approvalReview: await get(`${at}/review/status`, ApprovalReviewView),
          analytics: isSkipped(stats)
            ? stats
            : {
                retentionDays: stats.retentionDays,
                from: dates[0] ?? stats.from,
                to: dates.at(-1) ?? stats.to,
                days: dates.map((date) => days.get(date)),
              },
          comments,
          commentHistory: await pages(history, 500, AnnotationHistoryPage, (p) => p.entries),
          changeList:
            isSkipped(changes) && changes.skipped === "not_found"
              ? { skipped: "unavailable" }
              : changes,
        }),
      ),
    );

    const attachments: unknown[] = [];
    const threads = isSkipped(comments) ? [] : comments.threads;
    for (const file of threads.flatMap((t) => t.messages.flatMap((m) => m.attachments ?? []))) {
      const link = await get(`${at}/annotations/attachments/${file.id}`, AttachmentLink);
      if (isSkipped(link)) {
        attachments.push({ id: file.id, skipped: link.skipped });
        continue;
      }
      const path = `${root}/attachments/${file.id}${EXTENSIONS[file.contentType]}`;
      files.set(path, await download(link.url, file.sha256));
      attachments.push({ id: file.id, file: path, size: file.size, sha256: file.sha256 });
    }
    artifacts.push({
      id,
      name,
      versions,
      accessLog: isSkipped(log) ? log : { file: `${root}/access-log.jsonl`, lines: log.length },
      records: { file: `${root}/records.json` },
      ...(attachments.length > 0 ? { attachments } : {}),
    });
  }

  const only = { skipped: "dashboard_only" };
  files.set(
    "space.json",
    json(
      SpaceRecords.parse({
        format: 1,
        kind: "space",
        exportedAt,
        space: { ownerId, slug: null },
        workspace: null,
        members: null,
        invitations: null,
        groups: null,
        groupMembers: null,
        emailDomains: null,
        policies: null,
        serviceTokens: null,
        githubTrust: null,
        sso: null,
        scim: null,
        branding: only,
        webhooks: await get("/webhooks", WebhookList),
        integrations: only,
        auditStreams: only,
      }),
    ),
  );
  const audit = await fetch(`${origin}/api/v1/audit/export?format=jsonl`, { headers });
  const events = Buffer.from(await audit.arrayBuffer());
  files.set("audit.jsonl", events);
  files.set(
    "manifest.json",
    json(
      ExportManifest.parse({
        format: 2,
        space: "personal",
        ownerId,
        exportedAt,
        artifacts,
        audit: {
          file: "audit.jsonl",
          lines: events.toString().split("\n").filter(Boolean).length,
        },
        spaceRecords: { file: "space.json" },
        totals: {
          artifacts: artifacts.length,
          versions: versionCount,
          files: everyFile.length,
          bytes: everyFile.reduce((sum, file) => sum + file.size, 0),
        },
        complete: true,
      }),
    ),
  );
  return files;
}
