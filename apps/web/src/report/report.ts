// The public report page (app.portifact.com/report): anyone can report an artifact that breaks
// the Acceptable Use Policy, with a full notice of illegal content (the exact address, the
// explanation, the reporter's name and the statement of good faith). `?artifact=<id>` fills the
// artifact, which is how the reserved `/__portifact/report` path of every artifact origin links
// here. The name is never asked for a report of content that sexualizes minors.
import { mountSelect } from "@portifact/ui/select";
import type { ApiResponse, PageLocation } from "../auth/api.ts";
import { byId, hideSummary, setFieldError, showSummary, whileBusy } from "../auth/dom.ts";
import { messages } from "../auth/messages.ts";

export interface ReportEnv {
  /** Sends the report as JSON to `/api/v1/reports` on this origin. */
  send(body: unknown): Promise<ApiResponse>;
  location: PageLocation;
  /** The page's language, sent so the outcome email is written in it. */
  locale?: string | undefined;
}

const ID_PATTERN = /^[a-z2-7]{10}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Which field a 400 answer is about, from the `field: message` the API returns. */
function invalidField(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const message = (body as { error?: { message?: unknown } }).error?.message;
  return typeof message === "string" ? message.split(":", 1)[0] : undefined;
}

export function setupReport(doc: Document, env: ReportEnv): void {
  const form = byId<HTMLFormElement>(doc, "report-form");
  const summary = byId(doc, "error-summary");
  const status = byId(doc, "status");
  const button = byId<HTMLButtonElement>(doc, "send");
  const artifact = byId<HTMLInputElement>(doc, "artifact");
  // The design system's select, not the browser's, so its list looks the same everywhere.
  const reason = mountSelect(byId(doc, "reason-field"));
  const details = byId<HTMLTextAreaElement>(doc, "details");
  const email = byId<HTMLInputElement>(doc, "email");
  const name = byId<HTMLInputElement>(doc, "name");
  const nameField = byId(doc, "name-field");
  const confirmed = byId<HTMLInputElement>(doc, "confirmed");
  const errors = {
    artifact: byId(doc, "artifact-error"),
    reason: byId(doc, "reason-error"),
    details: byId(doc, "details-error"),
    name: byId(doc, "name-error"),
    email: byId(doc, "email-error"),
    confirmed: byId(doc, "confirmed-error"),
  };
  const inputs = { artifact, reason: reason.trigger, details, name, email, confirmed } as const;
  type Field = keyof typeof inputs;

  const given = new URLSearchParams(env.location.search).get("artifact")?.trim().toLowerCase();
  if (given && ID_PATTERN.test(given)) artifact.value = given;

  // A report of content that sexualizes minors never asks for the reporter's name.
  const showName = () => {
    const hide = reason.value === "child_safety";
    nameField.hidden = hide;
    if (hide) name.value = "";
  };
  reason.trigger.addEventListener("change", showName);
  showName();

  const clear = () => {
    for (const name of Object.keys(inputs) as Field[]) {
      setFieldError(inputs[name] as HTMLInputElement, errors[name], undefined);
    }
    hideSummary(summary);
  };
  const fail = (name: Field, message: string) => {
    setFieldError(inputs[name] as HTMLInputElement, errors[name], message);
    showSummary(summary, message);
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    clear();
    const values = {
      artifact: artifact.value.trim(),
      reason: reason.value,
      details: details.value.trim(),
      name: reason.value === "child_safety" ? "" : name.value.trim(),
      email: email.value.trim(),
    };
    if (!values.artifact) return fail("artifact", messages.report.artifactRequired);
    if (!values.reason) return fail("reason", messages.report.reasonRequired);
    if (values.email && !EMAIL_PATTERN.test(values.email)) {
      return fail("email", messages.report.emailInvalid);
    }
    if (!confirmed.checked) return fail("confirmed", messages.report.confirmRequired);
    void whileBusy(button, async () => {
      const response = await env.send({
        artifact: values.artifact,
        reason: values.reason,
        ...(values.details ? { details: values.details } : {}),
        ...(values.name ? { name: values.name } : {}),
        ...(values.email ? { email: values.email } : {}),
        confirmed: true,
        ...(env.locale ? { locale: env.locale } : {}),
      });
      if (response.status === 202) {
        form.hidden = true;
        const done = byId(doc, "done");
        done.hidden = false;
        status.textContent = messages.report.sent;
        byId(doc, "done-heading").focus();
        return;
      }
      if (response.status === 0) return showSummary(summary, messages.report.network);
      if (response.status === 429) return showSummary(summary, messages.report.rateLimited);
      if (response.status === 400) {
        const field = invalidField(response.body);
        if (field === "details") return fail("details", messages.report.detailsInvalid);
        if (field === "email") return fail("email", messages.report.emailInvalid);
        if (field === "name") return fail("name", messages.report.nameInvalid);
        if (field === "reason") return fail("reason", messages.report.reasonRequired);
        return fail("artifact", messages.report.artifactInvalid);
      }
      showSummary(summary, messages.report.failed);
    });
  });
}

/** Posts JSON to the report endpoint on this origin; a network failure answers status 0. */
export function reportSender(fetchImpl: typeof fetch): (body: unknown) => Promise<ApiResponse> {
  return async (body) => {
    try {
      const response = await fetchImpl("/api/v1/reports", {
        method: "POST",
        credentials: "omit",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const text = await response.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      return { status: response.status, body: parsed };
    } catch {
      return { status: 0, body: null };
    }
  };
}
