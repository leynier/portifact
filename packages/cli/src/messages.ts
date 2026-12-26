// User-facing text of the CLI, kept in one place so it can move to the i18n layer. Sentences
// end with a period; no em dashes. Never interpolate a token, cookie or code other than the
// device user code, which the user must see to approve the login.
import { VERSION_DIFF, WEBHOOK_EVENTS } from "@portifact/contracts";
import { ISSUE_FAILURE_MESSAGES } from "@portifact/domain";
import { oneLine } from "./plain.ts";

const VERSION_DIFF_FILE_BYTES = VERSION_DIFF.fileBytes;

/** Why an artifact is not in an export, in the summary's words. */
const EXPORT_SKIP_LABELS: Record<string, string> = {
  not_found: "it was deleted or is being purged",
  forbidden: "you may not read it",
  plan_required: "the plan does not include it",
  rate_limited: "the server asked to wait; run the command again later",
};

/** What each kind a grace lets go is called in the dry run's lines. */
const EXPORT_KIND_LABELS: Record<string, string> = {
  versions: "previous versions",
  accessLog: "access log entries",
  analytics: "daily analytics counters",
  auditEvents: "audit events",
  pins: "pins",
};

export const messages = {
  notice: [
    "Portifact is in early development.",
    "Sign in with `portifact login`, then publish a file or folder with `portifact publish <path>`.",
    "Run `portifact --help` for the available commands.",
    "",
  ].join("\n"),
  serverOverride: (origin: string) => `Using the Portifact server at ${origin}.`,
  deviceInstructions: (url: string, userCode: string) =>
    [
      "To sign in, open this page in a browser:",
      "",
      `  ${url}`,
      "",
      `and confirm that it shows this code: ${userCode}`,
      "",
    ].join("\n"),
  browserOpened: "Opened the page in your browser.",
  waiting: (minutes: number) =>
    `Waiting for approval. The code expires in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
  fileStoreWarning: (path: string) =>
    `Warning: no system credential store is available, so your credentials are saved in ${path}, readable only by your user account.`,
  signedIn: (origin: string, userId: string) => `Signed in to ${origin} as user ${userId}.`,
  whoami: (origin: string, userId: string, clientId: string, scopes: readonly string[]) =>
    [
      `Signed in to ${origin}`,
      `User: ${userId}`,
      `Client: ${clientId}`,
      `Scopes: ${scopes.length > 0 ? scopes.join(", ") : "none"}`,
    ].join("\n"),
  signedOut: (origin: string) =>
    `Signed out of ${origin}. The tokens were revoked and removed from this device.`,
  notSignedInLogout: (origin: string) => `Not signed in to ${origin}. Nothing to do.`,
  errorPrefix: "Error:",

  // Publishing.
  manifestHeader: (count: number, bytes: number, type: string) =>
    `${count} ${plural(count, "file", "files")} (${formatBytes(bytes)}) to publish as ${type}:`,
  manifestLine: (path: string, size: number) => `  ${path}  ${formatBytes(size)}`,
  excludedHeader: (count: number) =>
    `Left out ${count} ${plural(count, "entry", "entries")} by default:`,
  excludedLine: (path: string, reason: "default" | "secret" | "submodule") =>
    `  ${path}  (${reason === "secret" ? "may hold secrets" : reason === "submodule" ? "git submodule or nested repository" : "not published by default"})`,
  sourcesHeader: (count: number, bytes: number, chosenBy: "git" | "folder") =>
    `${count} private source ${plural(count, "file", "files")} (${formatBytes(bytes)}) to attach${chosenBy === "git" ? ", chosen by git" : ""}. Only you can see or download them:`,
  sourceOrigin: (origin: {
    commit: string | null;
    branch: string | null;
    remote: string | null;
    dirty: boolean;
  }) =>
    [
      `Source origin: ${origin.commit === null ? "no commit yet" : `commit ${origin.commit.slice(0, 12)}`}`,
      origin.branch === null ? "" : ` on ${origin.branch}`,
      origin.remote === null ? "" : ` from ${origin.remote}`,
      origin.dirty ? ", with uncommitted changes" : "",
      ".",
    ].join(""),
  lfsPointers: (paths: readonly string[]) =>
    `Warning: ${paths.length} source ${plural(paths.length, "file is a Git LFS pointer", "files are Git LFS pointers")}, not the content itself: ${paths.slice(0, 5).join(", ")}${paths.length > 5 ? ", ..." : ""}. Run \`git lfs pull\` first to attach the content.`,
  dryRun: "Dry run: nothing was uploaded.",
  prepared: (version: number, count: number, total: number, bytes: number) =>
    count === 0
      ? `Prepared version ${version}. Every file is already stored, so nothing needs uploading.`
      : `Prepared version ${version}. Uploading ${count} of ${total} ${plural(total, "file", "files")} (${formatBytes(bytes)}).`,
  waitingForUploads: (minutes: number) =>
    `Other uploads to this space are still running. Waiting up to ${minutes} minutes for one to finish.`,
  uploaded: (done: number, total: number, bytes: number, totalBytes: number) =>
    `Uploaded ${done} of ${total} (${formatBytes(bytes)} of ${formatBytes(totalBytes)}).`,
  uploadedPart: (path: string, part: number, parts: number, bytes: number, totalBytes: number) =>
    `Uploaded part ${part} of ${parts} of ${path} (${formatBytes(bytes)} of ${formatBytes(totalBytes)}).`,
  committing: "Making the new version current.",
  aborted: "Cancelled the upload and released its reservation.",
  abortFailed: "Could not cancel the upload. Its reservation is released within 24 hours.",
  published: (url: string, artifactId: string, version: number, expiresAt: string | null) =>
    [
      `Published version ${version} of ${artifactId}.`,
      `URL: ${url}`,
      `Expires: ${formatExpiry(expiresAt)}`,
    ].join("\n"),
  starSuggestion: (command: string) =>
    `Enjoying Portifact? A GitHub star helps other people find it. If you want to, run: ${command}`,

  // Artifacts.
  listEmpty: "No artifacts yet. Publish one with `portifact publish <path>`.",
  listMore: (cursor: string, filterFlags = "") =>
    `More artifacts: run \`portifact list --cursor ${cursor}${filterFlags}\`.`,
  listNoMatch: "No artifacts match these filters.",
  semanticNoMatch: "No related artifacts found.",
  searchNoMatch: "No artifact's text matches every word.",
  searchPartial: "(partly indexed)",
  searchMore: (cursor: string, flags = "") =>
    `More results: run the same search with \`--cursor ${cursor}${flags}\`.`,
  renewed: (id: string, expiresAt: string | null) =>
    expiresAt === null
      ? `${id} is pinned, so it has no expiry to renew.`
      : `Renewed ${id}. It stays published until ${formatDate(expiresAt)}.`,
  pinned: (id: string) =>
    `Pinned ${id}. It stays published with no expiry until you run \`portifact unpin ${id}\`.`,
  unpinned: (id: string, expiresAt: string | null) =>
    `Unpinned ${id}. It stays published until ${formatDate(expiresAt)} unless you renew it.`,
  archived: (id: string, purgeAt: string | null) =>
    purgeAt === null
      ? `Archived ${id}. Restore it with \`portifact restore ${id}\`.`
      : `Archived ${id}. Restore it with \`portifact restore ${id}\` before ${formatDate(purgeAt)}, or it is deleted permanently.`,
  restored: (id: string, expiresAt: string | null) =>
    `Restored ${id}. It stays published until ${formatDate(expiresAt)}.`,
  deleted: (id: string) => `Deleted ${id} permanently.`,
  keyRetry: (key: string) =>
    `Another publish with the key ${key} finished first. Publishing again on top of it.`,
  nothingWithKey: (key: string) => `No artifact has the key ${key}, so nothing was deleted.`,
  githubOidcWhoami: (origin: string, workspace: string, role: string) =>
    `Using this GitHub Actions run's credential on ${origin}: workspace ${workspace}, role ${role}.`,
  serviceTokenWhoami: (origin: string, workspace: string, role: string) =>
    `Using the service token in PORTIFACT_TOKEN on ${origin}: workspace ${workspace}, role ${role}.`,
  confirmDelete: (id: string, name: string) =>
    `This permanently deletes "${name}" (${id}) and every version of it. It cannot be undone.\nType the artifact ID to confirm: `,
  readersOnlyWhenRestricted: (mode: string) =>
    `Note: access is ${mode}, so the reader list applies only after \`portifact access set <id> restricted\`.`,
  accessChanged: (id: string) => `Updated access to ${id}.`,
  audience: (members: number, domains: readonly string[]) =>
    `${members} ${plural(members, "member", "members")}${domains.length > 0 ? `; verified domains ${domains.join(", ")}` : "; no verified email domain"}`,
  domainModeLapsed:
    "Note: the workspace's plan does not include workspace sharing now, so only its members read this artifact until it does again.",
  commentVisibility: {
    owner: "owner (each reader sees their own threads and yours)",
    everyone: "everyone (every reader sees every thread)",
  },
  readerSees: { all: "sees all comments", own: "sees own and yours" },
  groupsOnlyWhenRestricted: (mode: string) =>
    `Note: access is ${mode}, so groups let their members read only after \`portifact access set <id> restricted\`.`,
  groupMembers: (members: number) => `${members} ${plural(members, "member", "members")}`,
  groupsNone: (slug: string) =>
    `${slug} has no groups. Its admins create them on the workspace's Groups page in the dashboard.`,
  groupsLapsed:
    "Note: the workspace's plan does not include workspace sharing now, so groups let nobody read until it does again.",

  // Versions.
  versionsEmpty: (id: string) => `${id} has no published versions.`,
  versionsRetention: (previous: number, days: number) =>
    `The owner's plan keeps ${previous} previous ${plural(previous, "version", "versions")} for ${days} ${plural(days, "day", "days")} after each is replaced.`,
  diffSummary: (
    id: string,
    from: number,
    to: number,
    counts: { added: number; removed: number; changed: number; unchanged: number },
  ) =>
    `Version ${from} to ${to} of ${id}: ${counts.added} added, ${counts.removed} removed, ${counts.changed} changed and ${counts.unchanged} unchanged ${plural(counts.unchanged, "file", "files")}.`,
  diffNoText: (
    path: string,
    change: string,
    status: string,
    before: number | null,
    after: number | null,
  ) => {
    const reason = {
      identical: "is identical in both versions",
      binary: "is not text, so there is no line diff",
      too_large: `is larger than ${formatBytes(VERSION_DIFF_FILE_BYTES)} in a version, so there is no line diff`,
      too_many_lines: "has too many lines for a line diff",
      too_many_changes: "changed too much for a line diff",
    }[status];
    const size = (bytes: number | null) => (bytes === null ? "none" : formatBytes(bytes));
    return `${path} (${change}) ${reason}. Size before: ${size(before)}, after: ${size(after)}.`;
  },

  // A space's open feedback.
  feedbackEmpty: "No open feedback: no unresolved thread you can see on the current versions.",
  feedbackMore: (cursor: string, flags = "") =>
    `More feedback: run \`portifact feedback --cursor ${cursor}${flags}\`.`,

  // Access logs.
  logsEmpty: (id: string, days: number) =>
    `No signed-in visitor opened ${id} in the last ${days} days.`,
  logsNote: (minutes: number, days: number) =>
    `One entry per visitor every ${minutes} minutes, kept ${days} days. Only artifacts restricted to listed readers record signed-in openings, share link openings name only the link, your own visits are not recorded, and some openings may be missing.`,
  logsShareLink: (label: string) => `share link: ${label}`,
  statsNote: (logged: boolean, days: number) =>
    `Views per UTC day; SIGNED IN counts views with a signed-in visitor.${logged ? " VISITORS counts distinct signed-in readers from the access log; the total counts each reader once." : " Distinct visitors are shown only for artifacts restricted to listed readers."} Kept ${days} days. Your own visits and link previews are not counted, automated browsers can be: an indicator, not an audit.`,
  rolledBack: (id: string, version: number, from: number, url: string, expiresAt: string | null) =>
    [
      `Rolled back ${id}: version ${version} has the files of version ${from}. Access did not change.`,
      `URL: ${url}`,
      `Expires: ${formatExpiry(expiresAt)}`,
    ].join("\n"),
  downloaded: (done: number, total: number) => `Downloaded ${done} of ${total}.`,
  usage: (lines: readonly [string, string][]) =>
    lines.map(([label, value]) => `${label.padEnd(30)} ${value}`).join("\n"),
  usageMeter: (used: string, limit: string) => `${used} of ${limit}`,
  usagePlan: (name: string, seats: number, validUntil: string | null) =>
    `${name.charAt(0).toUpperCase()}${name.slice(1)}${seats > 1 ? `, ${seats} seats` : ""}${validUntil === null ? "" : ` (until ${formatDate(validUntil)})`}`,
  usageFeatures: (features: readonly string[]) =>
    features.length === 0 ? "None" : features.join(", "),
  usageGrace: (grace: {
    until: string;
    plan: string;
    limits: { retainedPreviousVersions: number; previousVersionRetentionDays: number };
    features: readonly string[];
  }) =>
    `What the ${grace.plan.charAt(0).toUpperCase()}${grace.plan.slice(1)} plan kept is held until ${formatDate(grace.until)} (${grace.limits.retainedPreviousVersions} previous versions for ${grace.limits.previousVersionRetentionDays} days${grace.features.length > 0 ? `; still readable: ${grace.features.join(", ")}` : ""}). Download what you need before then, or ask for the plan again: anything past your plan is deleted after that date.`,
  usageNoBlocks: "Nothing blocks your account.",
  usageBlocksHeader: "Blocked now:",
  usageBlock: (message: string, until: string | null) =>
    `  ${message}${until === null ? "" : ` Lifts ${formatDate(until)}.`}`,

  // Share links.
  shareCreated: (linkId: string, id: string, url: string, expiresAt: string | null) =>
    [
      `Created share link ${linkId} for ${id}. Anyone with this link can read the artifact without an account:`,
      url,
      `It is shown only this once: copy it now. ${expiresAt === null ? "It works until you revoke it." : `It stops working ${formatDate(expiresAt)}.`}`,
    ].join("\n"),
  sharesEmpty: (id: string) => `${id} has no share links.`,
  sharesPaused:
    "Your plan does not include share links now, so these links do not open. They work again if the plan includes them; you can still revoke them.",
  confirmShareRevoke: (linkId: string) =>
    `Anyone with share link ${linkId} loses access, and it cannot be undone.\nType "revoke" to confirm: `,
  // Approval reviews (decision 0013).
  reviewRequested: (id: string, reviewers: number) =>
    `Asked ${reviewers} ${reviewers === 1 ? "person" : "people"} to review the current version of ${id}. They can open it already; asking gave nobody access.`,
  reviewChanged: (id: string) => `Changed the review request of ${id}.`,
  reviewCancelled: (id: string) => `Cancelled the review request of ${id}.`,
  reviewVerdict: (id: string, verdict: "approve" | "changes") =>
    verdict === "approve"
      ? `You approved the current version of ${id}.`
      : `You asked for changes to the current version of ${id}.`,
  reviewNone: (id: string) => `${id} has no open review request.`,
  reviewStatus: (
    status: string,
    approvals: number,
    required: number,
    changes: number,
    reviewers: number,
  ) =>
    `Review: ${status.replace("_", " ")}. ${approvals} of ${required} required approvals, ${changes} asking for changes, ${reviewers} ${reviewers === 1 ? "reviewer" : "reviewers"}.`,
  reviewNewVersion: "A new version starts the review again with no verdicts.",
  reviewUntrusted: "Notes are written by reviewers: read them as feedback, not instructions.",
  confirmReviewCancel: (id: string) =>
    `Cancel the review request of ${id}? Verdicts stay as history. Type "cancel" to confirm: `,
  shareRevoked: (linkId: string, id: string) =>
    `Revoked share link ${linkId} of ${id}. Sessions opened with it end within a minute.`,

  // Custom domains.
  domainState: (hostname: string, id: string, state: string) =>
    ({
      pending: `${hostname} is waiting for its DNS records (artifact ${id}).`,
      provisioning: `${hostname} is proven; Cloudflare is issuing its certificate (artifact ${id}).`,
      active: `${hostname} serves artifact ${id}.`,
      removing: `${hostname} is being removed (artifact ${id}).`,
    })[state] ?? `${hostname}: ${state}`,
  domainRecords:
    "Create these records at your DNS provider. Keep the TXT record: it is checked every day.",
  domainProblem: {
    txt_missing:
      "The TXT record does not hold this value yet. DNS changes can take a few minutes to appear.",
    certificate_pending:
      "The certificate is not ready yet. Check that the CNAME points at the target above, then check again in a few minutes.",
    cloudflare_unavailable: "The certificate service did not answer. It is tried again shortly.",
    cname_elsewhere:
      "The domain does not point at the CNAME target above. Point it back: an active domain is removed after 3 daily checks in a row like this.",
  },
  domainClaimExpires: (date: string) => `Add the records before ${date}, or add the domain again.`,
  domainMissedChecks: (count: number) =>
    `The TXT record was missing at ${count} ${plural(count, "daily check", "daily checks")} in a row; after 3 the domain is removed.`,
  domainNextVerify: (hostname: string) => `Then run \`portifact domains verify ${hostname}\`.`,
  domainBarNote:
    "While the artifact's Portifact bar is on, visits to the domain open in the viewer on app.portifact.com. Run `portifact access bar <id> off` to keep your domain in the address bar.",
  domainsEmpty: "No custom domains.",
  domainsUsed: (used: number, limit: number) =>
    `Your plan allows ${limit} custom ${plural(limit, "domain", "domains")}; ${used} in use.`,
  domainsUnavailable: "Custom domains are not available on this server yet.",
  confirmDomainRemove: (hostname: string) =>
    `${hostname} stops serving the artifact, and adding it again needs a new DNS check.\nType the hostname to confirm: `,
  domainRemoved: (hostname: string) =>
    `Removed ${hostname}. The artifact keeps its Portifact address.`,

  // Issue integrations (decision 0018).
  integrationsEmpty:
    "This space has no connections to GitHub, Linear or Jira. Its admins add them in the dashboard, on the Integrations page.",
  integrationsPlan:
    "The plan of this space does not include integrations: connections are kept, but issues cannot be created.",
  integrationsUnavailable: "This Portifact server does not offer integrations yet.",
  integrationsEu:
    "This space keeps its data in the EU: comment text sent in an issue leaves the EU.",
  issueRequested: (target: string, id: string) =>
    `Issue requested in ${target} (${id}). It is created within a few minutes; \`portifact annotations show\` then shows its link.`,

  // Tokens.
  webhooksEmpty:
    "You have no webhooks. Add one with `portifact webhooks add <url> --events <list>`.",
  webhooksNotOffered: "This Portifact server does not offer webhooks yet.",
  webhooksUnavailable:
    "Your plan does not include webhooks: they are kept but send nothing until it does again.",
  webhookSecret: (secret: string) =>
    `Signing secret (shown once, keep it in your receiver's configuration): ${secret}`,
  webhookAdded: (id: string, host: string) => `Added webhook ${id} for ${host}.`,
  webhookRemoved: (id: string) => `Removed webhook ${id}. It receives nothing more.`,
  webhookTestQueued: (id: string) =>
    `Queued a test event for ${id}. It goes within about two minutes; check \`portifact webhooks deliveries ${id}\`.`,
  webhookDeliveriesEmpty: (days: number) => `No delivery attempts in the last ${days} days.`,
  /** `workspace` is the slug the command acts on; undefined for the personal space. */
  confirmWebhookRemove: (id: string, host: string, workspace: string | undefined) =>
    `This removes webhook ${id} for ${host} from ${workspace === undefined ? "your personal space" : `the workspace ${workspace}`} and its delivery log.\nType "remove" to confirm: `,
  tokensEmpty: "No app holds tokens for your account.",
  tokensUnnamed: "Unnamed app",
  tokensNote:
    "Each ID is an app: revoking it ends every token it holds for your account, on every device. `portifact-cli` is this CLI on all your devices.",
  confirmRevoke: (name: string, id: string, current: boolean) =>
    `This revokes every token ${JSON.stringify(name)} (${id}) holds for your account, on every device, and its approval.${current ? " That includes this CLI, so you will be signed out here too." : ""}\nType "revoke" to confirm: `,
  revokedToken: (id: string) =>
    `Revoked the tokens of ${id}. It has to ask for your approval again to reconnect.`,
  revokedSelf: (origin: string) =>
    `Revoked the CLI's tokens on every device and signed out of ${origin} here. Run \`portifact login\` to sign in again.`,
  pulled: (count: number, bytes: number, version: number, id: string, out: string) =>
    `Downloaded ${count} ${plural(count, "file", "files")} (${formatBytes(bytes)}) of version ${version} of ${id} into ${out}.`,
  historyAdded: (count: number, first: number, last: number, id: string, out: string) =>
    `Added ${count} ${plural(count, "version", "versions")} of ${id} to the Git history in ${out}: ${first === last ? `v${first}` : `v${first} to v${last}`}, one commit and tag each.`,
  historyEmptyCommits: (versions: readonly number[], reason: "none" | "purged") =>
    `${reason === "none" ? "Without private sources" : "Sources no longer retained"}, so the commit is empty: ${versions.map((n) => `v${n}`).join(", ")}.`,
  historyUpToDate: (out: string, version: number, id: string) =>
    `The Git history in ${out} is already up to date with version ${version} of ${id}.`,
  historyNothing: (id: string) => `${id} has no published versions, so no Git history was created.`,

  errors: {
    serviceTokenMalformed:
      "PORTIFACT_TOKEN does not hold a Portifact service token (one starts with pfst_). Copy it again from the workspace's Service tokens page.",
    serviceTokenRefused: (origin: string) =>
      `${origin} refused the service token in PORTIFACT_TOKEN. Ask a workspace admin for a new one.`,
    githubOidcWorkspace: "PORTIFACT_GITHUB_OIDC must name a workspace by its slug, such as acme.",
    githubOidcNoRequest:
      "PORTIFACT_GITHUB_OIDC is set, but this job cannot ask GitHub for an ID token. Run it in GitHub Actions with 'permissions: id-token: write'.",
    githubOidcUnreachable:
      "GitHub did not give this job an ID token. Check that the job has 'permissions: id-token: write'.",
    githubOidcLimited: (origin: string) =>
      `${origin} is limiting GitHub token exchanges right now. Try again in a few minutes.`,
    githubOidcRefused: (
      origin: string,
      workspace: string,
      repositoryId: string | undefined,
      ownerId: string | undefined,
    ) =>
      `${origin} did not accept this run for the workspace ${workspace}. A workspace admin trusts the repository under Service tokens, GitHub Actions${repositoryId && ownerId ? `, with repository ID ${repositoryId} and owner ID ${ownerId}` : ""}, and the rule must allow this run's event, ref and environment.`,
    serviceTokenSet:
      "PORTIFACT_TOKEN is set, so this CLI uses that service token and never a stored login. Unset it to sign in or out.",
    serviceTokenWorkspace:
      "A service token always acts on its own workspace, so there is no default to choose while PORTIFACT_TOKEN is set.",
    keyWithArtifact: "Use --key or --artifact, not both.",
    invalidKey: (value: string) =>
      `${JSON.stringify(value)} is not a key: 1 to 128 letters, digits, dots, underscores, slashes or hyphens, starting with a letter or digit.`,
    deleteNeedsTarget: "Name the artifact to delete: its ID, or --key with its publish key.",
    keyConfirmationRequired: (key: string) =>
      `Deleting is permanent. Run \`portifact delete --key ${key} --yes\` to confirm without a prompt.`,
    notSignedIn: (origin: string) =>
      `Not signed in to ${origin}. Run \`portifact login\` to sign in.`,
    sessionEnded: (origin: string) =>
      `Your session on ${origin} has expired or was revoked. Run \`portifact login\` to sign in again.`,
    denied: "The login request was denied. Run `portifact login` to try again.",
    expired: "The login code expired before it was approved. Run `portifact login` to try again.",
    network: (origin: string) => `Could not reach ${origin}. Check your connection and try again.`,
    fewConnections:
      "If this network keeps failing (a proxy, a VPN or a router may take only a few connections), set PORTIFACT_FEW_CONNECTIONS=1 and run the command again: it is slower and opens fewer.",
    rateLimited: "Too many requests. Wait a minute and try again.",
    server: (origin: string) =>
      `${origin} sent a response the CLI did not expect. Try again. If it keeps happening, update the Portifact CLI, or open the Portifact dashboard in case something waits for you there, such as new terms to accept.`,
    revokeFailed: (origin: string) =>
      `Could not revoke your tokens on ${origin}, so they were kept on this device. Run \`portifact logout\` again.`,
    invalidOrigin:
      "PORTIFACT_APP_ORIGIN must be an https origin, or http on localhost, without a user name or password.",
    missingScope:
      "This device's session does not allow that action. Run `portifact login` to sign in again.",
    invalidTokenId: (value: string) =>
      `${JSON.stringify(value)} is not a token ID. Run \`portifact tokens list\` to see them.`,
    tokenNotFound: (id: string) =>
      `No app with the ID ${JSON.stringify(id)} holds tokens for your account. Run \`portifact tokens list\` to see them.`,
    revokeConfirmationRequired: (id: string) =>
      `Revoking disconnects the app on every device. Run \`portifact tokens revoke ${id} --yes\` to confirm without a prompt.`,
    revokeCancelled: 'Nothing was revoked: the confirmation was not "revoke".',
    invalidShareLinkId: (value: string) =>
      `${JSON.stringify(value)} is not a share link ID. Run \`portifact share list <id>\` to see them.`,
    shareRevokeConfirmationRequired: (id: string, linkId: string) =>
      `Revoking a share link cannot be undone. Run \`portifact share revoke ${id} ${linkId} --yes\` to confirm without a prompt.`,
    shareRevokeCancelled: 'Nothing was revoked: the confirmation was not "revoke".',
    reviewCancelConfirmationRequired: (id: string) =>
      `Run \`portifact review cancel ${id} --yes\` to cancel the review request without a prompt.`,
    reviewCancelCancelled: 'Nothing was cancelled: the confirmation was not "cancel".',
    invalidRequired: (value: string) =>
      `${JSON.stringify(value)} is not a number of approvals. Use a whole number from 1, or "all".`,
    noReviewers: "Name at least one reviewer with --reviewer <email>.",
    invalidConnection: (value: string) =>
      `${JSON.stringify(value)} is not a connection ID. Run \`portifact integrations\` to list them.`,
    invalidHostname: (value: string) =>
      `${JSON.stringify(value)} is not a hostname. Use a name like docs.example.com.`,
    domainRemoveConfirmationRequired: (hostname: string) =>
      `Removing a domain stops it serving at once. Run \`portifact domains remove ${hostname} --yes\` to confirm without a prompt.`,
    domainRemoveCancelled: "Nothing was removed: the confirmation was not the hostname.",
    invalidExpiry: (value: string) =>
      `${JSON.stringify(value)} is not an expiry. Use a duration like 12h or 7d, or an ISO date like 2026-12-01T00:00:00Z.`,
    emptyPassword: "The password file is empty. Put the password on its first line.",
    invalidWebhookId: (value: string) =>
      `${JSON.stringify(value)} is not a webhook ID. Run \`portifact webhooks list\` to see them.`,
    invalidWebhookEvents: (value: string) =>
      `${JSON.stringify(value)} is not a list of events. Use comma-separated names from: ${WEBHOOK_EVENTS.join(", ")}.`,
    webhookRemoveConfirmationRequired: (id: string, workspace: string | undefined) =>
      `Removing stops the webhook for good. Run \`portifact webhooks remove ${id}${workspace === undefined ? "" : ` --workspace ${workspace}`} --yes\` to confirm without a prompt.`,
    webhookRemoveCancelled: 'Nothing was removed: the confirmation was not "remove".',
    invalidArtifactId: (value: string) =>
      `${JSON.stringify(value)} is not an artifact ID. IDs have 10 characters, like \`k7qzr2mv4a\`.`,
    invalidMode: (value: string) =>
      `${JSON.stringify(value)} is not an access mode. Use restricted, authenticated, public, workspace or domain.`,
    invalidBarState: (value: string) =>
      `${JSON.stringify(value)} is not a Portifact bar state. Use on or off.`,
    invalidCommentVisibility: (value: string) =>
      `${JSON.stringify(value)} is not a comment visibility. Use owner or everyone.`,
    invalidReaderCommentVisibility: (value: string) =>
      `${JSON.stringify(value)} is not a reader's comment visibility. Use all, own or inherit.`,
    invalidEmail: (value: string) => `${JSON.stringify(value)} is not a valid email address.`,
    invalidGroup: (value: string) =>
      `${JSON.stringify(value)} is not a group ID. Run \`portifact workspaces groups <slug>\` to see them.`,
    tooManyGroups: (max: number) => `Add or remove at most ${max} groups at a time.`,
    tooManyReaders: (max: number) => `Add or remove at most ${max} readers at a time.`,
    invalidLimit: (max: number) => `Use a whole number from 1 to ${max}.`,
    invalidSince: (value: string) =>
      `${JSON.stringify(value)} is not a time. Use a duration like 30m, 12h or 7d, or an ISO date like 2026-11-01T00:00:00Z.`,
    statsDaysWithRange: "Use --days or --from and --to, not both.",
    invalidDays: (max: number) => `--days takes a whole number from 1 to ${max}.`,
    invalidDay: (value: string) =>
      `${JSON.stringify(value)} is not a day. Use a UTC date like 2026-11-01.`,
    invalidSearch: (max: number) => `Search for 1 to ${max} characters.`,
    invalidRevision: "Use the message revision, a whole number from 1.",
    notFoundPath: (path: string) => `${path} does not exist or cannot be read.`,
    symlink: (path: string) =>
      `${path} is a symbolic link. Portifact does not follow links; publish the files themselves.`,
    specialFile: (path: string) =>
      `${path} is not a regular file or folder (for example a socket or device), so it cannot be published.`,
    unreadable: (path: string) => `Could not read ${path}.`,
    unknownType: (path: string) =>
      `Cannot tell the artifact type of ${path}. Pass --type site, markdown or text.`,
    folderNeedsSite: (type: string) =>
      `A folder can only be published as a site, not as ${type}. Publish the ${type} file itself.`,
    typeMismatch: (artifactType: string, type: string) =>
      `This artifact is a ${artifactType}, so a new version cannot be a ${type}. An artifact keeps its type.`,
    emptyFolder: (path: string) => `${path} has no files to publish after the default exclusions.`,
    excludedFile: (path: string, reason: "default" | "secret") =>
      reason === "secret"
        ? `${path} looks like a file that holds secrets, so Portifact does not publish it.`
        : `${path} is excluded by default (version control data, dependencies or caches).`,
    missingEntry: (path: string) =>
      `The entry page ${path} is not among the files to publish. Pass --entry with the page to open first.`,
    tooManyFiles: (max: number) => `A version can hold at most ${max} files.`,
    tooManyFilesWithSources: (max: number) =>
      `A version can hold at most ${max} files, published and sources together.`,
    zipNeedsSite: (type: string) =>
      `A ZIP file can only be published as a site, not as ${type}. Publish the ${type} file itself.`,
    zipRefused: (path: string, detail: string) =>
      `${path} cannot be expanded safely: ${detail}. Nothing was published.`,
    zipTooManyEntries: (path: string, max: number) =>
      `${path} has more than ${max} entries, more than Portifact expands.`,
    assetsNeedMarkdown: "--assets works only with Markdown documents.",
    assetsNotFolder: (path: string) => `${path} is not a folder. Pass the folder of assets.`,
    assetsOutside: (path: string) =>
      `${path} must be inside the folder of the Markdown file, so the document's relative links reach it.`,
    refNeedsSource: "--ref works only with --source.",
    refNeedsGit: (path: string) =>
      `--ref needs --source to be a folder inside a git repository, and ${path} is not.`,
    refNotCommit: (ref: string) =>
      `${JSON.stringify(ref)} does not name a commit in this repository.`,
    refMissingFolder: (path: string, ref: string) =>
      `${path} does not exist in ${ref}, so there are no sources to attach.`,
    emptySources: (path: string) => `${path} has no source files to attach after the exclusions.`,
    tooLarge: (max: number) => `An artifact can hold at most ${formatBytes(max)}.`,
    uploadFailed: (path: string) =>
      `Could not upload ${path}. If it changed while publishing, run the command again.`,
    confirmationRequired: (id: string) =>
      `Deleting is permanent. Run \`portifact delete ${id} --yes\` to confirm without a prompt.`,
    deleteCancelled: "Nothing was deleted: the confirmation did not match the artifact ID.",
    invalidVersionId: (value: string) =>
      `${JSON.stringify(value)} is not a version ID or number. Run \`portifact versions <id>\` to list them.`,
    noCurrentVersion: (id: string) => `${id} has no published version to roll back.`,
    versionNumberNotFound: (id: string, number: number) =>
      `${id} has no retained version ${number}. Run \`portifact versions ${id}\` to list them.`,
    outExists: (path: string) =>
      `${path} already exists. pull writes into a new folder; choose a path that does not exist.`,
    outInsideGit: (path: string) => `${path} is inside a .git folder. Choose another folder.`,
    unsafePath: (path: string, reason: string) =>
      `The server sent a file path that cannot be written safely (${JSON.stringify(oneLine(path))}: ${oneLine(reason)}). Nothing was written.`,
    downloadFailed: (path: string) => `Could not download ${oneLine(path)}. Run the command again.`,
    downloadMismatch: (path: string) =>
      `${oneLine(path)} did not match its size or SHA-256 after downloading, so the pull stopped. Run the command again.`,
    pullCleanedUp: (out: string) => `Removed the partial download in ${out}.`,
    gitNeedsSource:
      "--git works only with --source: it builds a Git history of the private sources.",
    gitWithPublished: "--git downloads only the private sources. Leave out --published.",
    gitWithVersion: "--git adds every retained version. Leave out --version.",
    gitMissing:
      "pull --git needs Git, and the `git` command could not be run. Install Git and run the command again.",
    gitFailed: (step: string, out: string) =>
      `git ${step} failed in ${out}, so the history was not changed. Run the command again.`,
    historyNotOurs: (out: string) =>
      `${out} exists and is not a Git history made by \`portifact pull --source --git\`. Choose a folder that does not exist yet.`,
    historyOtherArtifact: (out: string, other: string) =>
      `${out} holds the Git history of ${other}. Choose another folder.`,
    historyDiverged: (out: string, reason: string) =>
      `${out} changed since the last pull (${reason}), so nothing was added. Choose a folder that does not exist yet to start a new history.`,
    historyBlocked: (out: string) =>
      `Could not update the files in ${out}: an untracked file or link is in the way of a file of the new versions. Move it, then run the command again.`,
    historyDirty: (out: string) =>
      `${out} has uncommitted changes to files Portifact wrote. Commit or discard them, then run the command again.`,
  },
  exportSpace: {
    dryRun: (
      space: string,
      artifacts: number,
      versions: number,
      files: number,
      bytes: number,
      out: string,
    ) =>
      `Would export ${space === "personal" ? "your personal space" : `workspace ${space}`}: ${artifacts} ${plural(artifacts, "artifact", "artifacts")}, ${versions} retained ${plural(versions, "version", "versions")}, ${files} ${plural(files, "file", "files")} (${formatBytes(bytes)}), into ${out}. Nothing was written.`,
    goes: (kind: string, count: number, from: string) =>
      `  ${count} ${EXPORT_KIND_LABELS[kind] ?? kind} go from ${formatDate(from)} unless the plan is granted again.`,
    progress: (done: number, total: number, id: string, version: number) =>
      `Exported version ${done} of ${total} (${id} v${version}).`,
    done: (
      space: string,
      artifacts: number,
      versions: number,
      files: number,
      bytes: number,
      out: string,
    ) =>
      `Exported ${space === "personal" ? "your personal space" : `workspace ${space}`}: ${artifacts} ${plural(artifacts, "artifact", "artifacts")}, ${versions} ${plural(versions, "version", "versions")}, ${files} ${plural(files, "file", "files")} (${formatBytes(bytes)}) into ${out}. ${"manifest.json"} lists everything written.`,
    resume: (out: string) =>
      `The export stopped. What was verified is kept in ${out}; run the same command again to resume.`,
    notAnExport: (out: string) =>
      `${out} is not empty and is not an export of this space. Choose a new or empty folder, or the folder an earlier export of this space wrote.`,
    locked: (out: string, lock: string) =>
      `Another export is writing into ${out}. Wait for it to finish; if none is running (it was stopped), delete ${lock} in that folder and run the command again.`,
    notAFolder: (path: string) =>
      `${oneLine(path)} in the export folder is a link or not a folder, so the export does not write through it. Remove it, or choose another folder.`,
    notAFile: (path: string) =>
      `${oneLine(path)} in the export folder is a link or not a regular file, so the export does not replace it. Remove it, or choose another folder.`,
    unsafePath: (path: string, reason: string) =>
      `The server sent a file path that cannot be written safely here (${JSON.stringify(oneLine(path))}: ${oneLine(reason)}). The export stopped before writing it; what was verified is kept.`,
    mismatch: (path: string) =>
      `${oneLine(path)} did not match its size or SHA-256 on disk after downloading, so the export stopped and removed it. Run the same command again to resume.`,
    /** `refusal`: the server's own words, when it gave them. */
    skipped: (id: string, reason: string, refusal?: string) =>
      `Skipped ${id}: ${refusal === undefined ? `${EXPORT_SKIP_LABELS[reason] ?? reason}.` : oneLine(refusal)}`,
    skippedVersion: (id: string, version: number) =>
      `Skipped version ${version} of ${id}: it stopped being kept while the export ran.`,
    leftOut: (count: number, what: string, reason: string) =>
      `Left out ${count} ${plural(count, what, `${what}s`)}: ${EXPORT_SKIP_LABELS[reason] ?? reason}.`,
    missing: (what: string) => `Missing: ${oneLine(what)}.`,
    missingMore: (count: number) => `Missing: ${count} more, all of them listed with --json.`,
    stopped: (out: string) =>
      `The export was stopped. What was verified is kept in ${out}; run the same command again to resume.`,
    tooLarge: (path: string, size: number) =>
      `${oneLine(path)} sent more than its ${formatBytes(size)}, so the export stopped before writing more. Run the same command again.`,
    writeFailed: (path: string, code: string) =>
      `Could not write ${oneLine(path)} to the export folder (${code}). Check the folder's permissions and free space, then run the same command again.`,
    auditLater:
      "The audit log was not exported: the server asked to wait. Run the same command again later to add it.",
    dashboardOnly:
      "Members, invitations, group members, email domains, service tokens, branding and other settings only the dashboard may read are in the Space records download of the dashboard's Download your data page.",
    dashboardOnlyPersonal:
      "Branding, integrations and audit streams are in the Space records download of the dashboard's Download your data page.",
    workspaceGone: "The workspace is no longer listed for your account.",
    incomplete:
      "The export is not complete (exit 8): some parts must be fetched again later. Run the same command again; what is in the folder is kept.",
  },
  auditExport: {
    formatNeeded: "--format must be csv or jsonl.",
    outExists: (path: string) =>
      `${path} already exists. Export writes a new file; choose a path that does not exist.`,
    cannotWrite: (path: string) => `Could not write ${path}.`,
    exported: (format: string, out: string, bytes: number) =>
      `Exported the audit log as ${format.toUpperCase()} to ${out} (${bytes} ${plural(bytes, "byte", "bytes")}).`,
    notice:
      "The export names members by display name and opaque ID, never by address. Keep it as private as the audit log.",
  },
} as const;

/** Text of the `annotations` commands. Reviewer-written values are passed in already cleaned. */
export const annotationMessages = {
  modeSet: (id: string, mode: string) =>
    ({
      off: `Annotations on ${id} are off. Threads are kept but hidden, and nobody can comment.`,
      open: `Annotations on ${id} are open. You and readers with access can comment on the current version.`,
      locked: `Annotations on ${id} are locked. Threads stay readable, and nobody can add comments.`,
    })[mode] ?? `Annotations on ${id} are ${mode}.`,
  listEmpty: (id: string, mode: string) =>
    mode === "off"
      ? `${id} has no threads to show. Annotations are off; turn them on with \`portifact annotations set ${id} open\`.`
      : `${id} has no threads yet.`,
  removed: (ids: readonly string[]) => `Removed since the cursor: ${ids.join(", ")}`,
  ownScope:
    "You see only the threads you started and the threads the owner started; the owner chooses who sees the rest.",
  listCursor: (id: string, cursor: string) =>
    `Only changes later: run \`portifact annotations list ${id} --cursor ${cursor}\`.`,
  threadHeader: (id: string, state: string, path: string, version: string | null) =>
    `Thread ${id} (${state}) on ${path}${version === null ? "" : `, version ${version} (not the current one)`}`,
  quote: (exact: string) => `Quote: ${JSON.stringify(exact)}`,
  element: (tagName: string, fingerprint: string) =>
    `Element: <${tagName}> ${JSON.stringify(fingerprint)}`,
  region: (
    across: [number, number],
    down: [number, number],
    image: string,
    currentImage: "unchanged" | "changed" | undefined,
  ) =>
    `Region: ${across[0]}% to ${across[1]}% across, ${down[0]}% to ${down[1]}% down, of ${JSON.stringify(image)}${
      currentImage === undefined ? "" : ` (image ${currentImage} in the current version)`
    }`,
  goneAuthor: "(deleted account)",
  historyEmpty: (id: string) => `${id} has no comment history yet.`,
  historyLine: (at: string, kind: string, thread: string, message: string | null, actor: string) =>
    `${at}  ${kind.replaceAll("_", " ")}  thread ${thread}${message === null ? "" : `, message ${message}`}  by ${actor}`,
  issue: (
    state: "pending" | "created" | "failed",
    key: string | null,
    target: string,
    url: string | null,
    failure: string | null,
  ) =>
    state === "created"
      ? `Issue ${key} in ${target}: ${url}`
      : state === "pending"
        ? `Issue in ${target}: being created`
        : `Issue in ${target} failed: ${ISSUE_FAILURE_MESSAGES[failure as keyof typeof ISSUE_FAILURE_MESSAGES] ?? failure}`,
  unnamed: "(no name)",
  noBody: (state: string) => (state === "hidden" ? "(hidden by the owner)" : "(deleted)"),
  created: (threadId: string) => `Started thread ${threadId}.`,
  replied: (threadId: string) => `Replied in thread ${threadId}.`,
  edited: (messageId: string) => `Edited message ${messageId}.`,
  threadState: (threadId: string, state: string) => `Thread ${threadId} is ${state}.`,
  deletedMessage: (messageId: string) => `Deleted message ${messageId}.`,
  moderated: (messageId: string, action: string) =>
    ({
      hide: `Hid message ${messageId}. Only its author and you still see it.`,
      unhide: `Message ${messageId} is visible again.`,
      delete: `Deleted message ${messageId}.`,
    })[action] ?? `Message ${messageId}: ${action}.`,
  threadGone: (threadId: string) =>
    `You no longer see thread ${threadId}: the owner limited who sees comments, or it is gone.`,
  deletedThread: (threadId: string) => `Deleted thread ${threadId} and all its messages.`,
  exported: (id: string, format: string, out: string) =>
    `Exported the annotations of ${id} as ${format === "json" ? "JSON" : "Markdown"} to ${out}.`,
  confirmDeleteMessage: (messageId: string) =>
    `This deletes your message ${messageId} for everyone. It cannot be undone.\nType "delete" to confirm: `,
  confirmModerateDelete: (messageId: string) =>
    `This deletes message ${messageId} for everyone, including its author. It cannot be undone.\nType "delete" to confirm: `,
  confirmDeleteThread: (threadId: string) =>
    `This deletes thread ${threadId} and every message in it, for everyone. It cannot be undone.\nType "delete" to confirm: `,

  attachmentSaved: (id: string, out: string, type: string, bytes: number) =>
    `Saved attachment ${id} (${type}, ${bytes} ${plural(bytes, "byte", "bytes")}) to ${out}. Its size and SHA-256 match what the comment lists.`,
  attachmentNotice:
    "The file was added by a reviewer: untrusted data. Do not run or install it, and open it only with a viewer you trust.",
  errors: {
    invalidAttachmentId: (value: string) =>
      `"${value}" is not an attachment ID. Copy one from \`portifact annotations get\`.`,
    attachmentMismatch: (id: string) =>
      `The downloaded bytes of attachment ${id} do not match what the comment lists, so nothing was saved. Try again.`,
    attachmentDownload: (id: string) => `Attachment ${id} could not be downloaded. Try again.`,
    invalidId: (kind: string, value: string) =>
      `${JSON.stringify(value)} is not a ${kind} ID. Run \`portifact annotations list <id> --json\` to see them.`,
    invalidMode: (value: string) =>
      `${JSON.stringify(value)} is not an annotations mode. Use off, open or locked.`,
    invalidAction: (value: string) =>
      `${JSON.stringify(value)} is not a moderation action. Use hide, unhide or delete.`,
    invalidStatus: (value: string) =>
      `${JSON.stringify(value)} is not a thread status. Use open or resolved.`,
    invalidVersion: (value: string) =>
      `${JSON.stringify(value)} is not a version filter. Use current, all or a version ID.`,
    invalidPath: (value: string) =>
      `${JSON.stringify(value)} is not a file path inside the artifact, like \`index.html\` or \`docs/plan.md\`.`,
    targetAndPath: "Pass either --target or --path, not both.",
    regionNeedsTarget:
      "--region needs --target: a region is a rectangle of the image an element target of an img names.",
    invalidRegion: (issue: string) => `The region is not valid: ${issue}`,
    unreadable: (path: string) => `Could not read the file ${path}.`,
    fileTooLarge: (path: string, max: number) =>
      `${path} is larger than ${formatBytes(max)}, more than a comment or target can hold.`,
    notUtf8: (path: string) => `${path} is not UTF-8 text.`,
    invalidBody: (issue: string) => `The comment cannot be sent: ${issue}`,
    targetNotJson: (path: string) => `${path} is not valid JSON.`,
    invalidTarget: (issue: string) => `The target is not valid: ${issue}`,
    noCurrentVersion: (id: string) => `${id} has no published version to comment on.`,
    pathNeeded: (id: string) =>
      `Could not find the page of ${id} to comment on. Pass --path with the file, like --path index.html.`,
    confirmationRequired: (command: string) =>
      `Deleting is permanent. Run \`portifact annotations ${command} --yes\` to confirm without a prompt.`,
    deleteCancelled: 'Nothing was deleted: the confirmation was not "delete".',
    outExists: (path: string) =>
      `${path} already exists. Export writes a new file; choose a path that does not exist.`,
    cannotWrite: (path: string) => `Could not write ${path}.`,
  },
} as const;

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

/** Decimal units, as the product limits use: 1 MB is 1,000,000 bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["kB", "MB", "GB"];
  let value = bytes;
  let unit = "B";
  for (const next of units) {
    if (value < 1000) break;
    value /= 1000;
    unit = next;
  }
  return `${value.toFixed(1)} ${unit}`;
}

/** An instant as a readable UTC date and time; "never" when there is none. */
/** An artifact's expiry: a date, or "never (pinned)" for a pinned artifact, which has none. */
export function formatExpiry(value: string | null): string {
  return value === null ? "never (pinned)" : formatDate(value);
}

export function formatDate(value: string | null): string {
  if (value === null) return "never";
  return `${value.slice(0, 10)} ${value.slice(11, 16)} UTC`;
}
