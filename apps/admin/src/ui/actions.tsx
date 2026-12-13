// The panel's actions (decision 0030, second delivery). Each one is a form in a sheet with three
// steps: the form and a reason; the review, which shows the exact notice the action would email
// (rendered by the server from the jobs Worker's own templates), names the target and asks for
// the action's keyword (offered to copy) when the action harms or notifies someone; and the
// operator tool's own answer. The key is made once per attempt, so a retried request never runs
// the action twice. An action refused for an old sign-in signs the operator in again in a popup
// (./sign-in.ts) and then retries the same attempt by itself. An attempt whose outcome
// is unknown (a lost answer, a failure after the command started, `in_progress`) or that needs a
// new sign-in is kept, key and inputs, in the tab's session storage, so reopening the form (even
// after signing in again) retries that same attempt instead of making a new one.
import {
  type AdminActionName,
  AdminActionResult,
  type AdminNotice,
  AdminNoticePreview,
} from "@portifact/contracts/admin";
import {
  Button,
  Callout,
  Checkbox,
  CopyField,
  DetailList,
  LiveRegion,
  Select,
  type SelectOption,
  Sheet,
  TextArea,
  TextInput,
} from "@portifact/ui";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ApiError, postJson } from "./api.ts";
import { count } from "./format.ts";
import { Link } from "./router.tsx";
import { ACCESS_LOGOUT, type SignInOutcome, signInAgain, takeResume } from "./sign-in.ts";

/** `date` is a UTC date as the operator tool's `--until` reads it. */
type FieldKind = "text" | "textarea" | "select" | "checkbox" | "number" | "date";

export interface FieldSpec {
  name: string;
  label: string;
  kind: FieldKind;
  options?: readonly SelectOption[];
  required?: boolean;
  description?: string;
  /** The server's limit, with a counter under a text area. */
  maxLength?: number;
}

/** The characters of an action's reason, as the contract bounds it (`ADMIN_LIMITS.reasonMax`). */
const REASON_MAX = 500;
/** A UTC date or instant, as the contract's `UtcDate` takes it. */
const UTC_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/;

type Values = Record<string, string | boolean>;

type Problem =
  | { kind: "not_run"; message: string }
  | { kind: "login"; message: string; signIn: "idle" | "waiting" | SignInOutcome }
  | { kind: "unknown"; message: string; resumed: boolean };

export interface ActionSpec {
  action: AdminActionName;
  /** The button that opens it. */
  label: string;
  description: string;
  /** Actions that restrict, delete or end something are shown as dangerous. */
  danger?: boolean;
  fields: FieldSpec[];
  /** The values the page already knows, such as the artifact's ID. */
  fixed: Record<string, unknown>;
  /** What the form's fields start with, such as the plan as stored; selects else start first. */
  initial?: Values;
  /** Builds the fields the contract expects, when the form's values need reshaping. */
  shape?(values: Values): Record<string, unknown>;
  /** The section of the page's actions it belongs to, such as "Moderation". */
  group?: string;
  /** Why it does not fit the target's current state: the button is off, with this beside it. */
  unavailable?: string | undefined;
  /** A page to open after it is done, such as the workspace it created. */
  next?(values: Values): { to: string; label: string } | null;
}

type Errors = Record<string, string>;

/** The form's problems, field by field, as the contract would refuse them. */
export function formErrors(spec: ActionSpec, values: Values, reason: string): Errors {
  const errors: Errors = {};
  for (const field of spec.fields) {
    if (field.kind === "checkbox" || field.kind === "select") continue;
    const value = values[field.name];
    const text = typeof value === "string" ? value.trim() : "";
    if (text === "") {
      if (field.required) errors[field.name] = `Fill in ${field.label.toLowerCase()}.`;
    } else if (field.maxLength !== undefined && text.length > field.maxLength) {
      errors[field.name] = `Use at most ${count(field.maxLength)} characters.`;
    } else if (field.kind === "date" && !UTC_DATE.test(text)) {
      errors[field.name] = "Use a UTC date written as YYYY-MM-DD.";
    } else if (field.kind === "number" && !(Number(text) > 0)) {
      errors[field.name] = "Use a number above zero.";
    }
  }
  if (reason.trim() === "") errors.reason = "Say why, for the admin log.";
  else if (reason.trim().length > REASON_MAX) {
    errors.reason = `Use at most ${count(REASON_MAX)} characters.`;
  }
  return errors;
}

/** The filled fields as the review lists them: label and value, as the form showed them. */
export function filledFields(spec: ActionSpec, values: Values): { term: string; detail: string }[] {
  const out: { term: string; detail: string }[] = [];
  for (const field of spec.fields) {
    const value = values[field.name];
    if (field.kind === "checkbox") {
      if (value === true) out.push({ term: field.label, detail: "Yes" });
    } else if (typeof value === "string" && value.trim() !== "") {
      const option = field.options?.find((item) => item.value === value);
      out.push({ term: field.label, detail: option ? option.label : value.trim() });
    }
  }
  return out;
}

/** The form's values as the action's fields: empty text and unchecked boxes are left out. */
function plainFields(fields: FieldSpec[], values: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.name];
    if (field.kind === "checkbox") {
      if (value === true) out[field.name] = true;
    } else if (typeof value === "string" && value.trim() !== "") {
      out[field.name] = field.kind === "number" ? Number(value) : value.trim();
    }
  }
  return out;
}

const AUDIENCES: Record<AdminNotice["audience"], string> = {
  managers: "The people who manage it",
  managers_and_uploader: "The people who manage it, and the person who attached the file",
  data_authors: "Signed-in authors of its data, only those the decision names",
  reporter: "The reporter",
};

function newKey(): string {
  return `k_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** Refusals that guarantee the command did not run: anything else leaves the outcome unknown. */
const NOT_RUN = new Set([
  "login_required",
  "invalid_input",
  "confirmation_required",
  "idempotency_conflict",
  "forbidden",
  "method_not_allowed",
  "not_found",
]);

/** An attempt kept for a retry: the same key and the same inputs. */
interface Attempt {
  key: string;
  values: Values;
  reason: string;
  confirm: string;
}

const storageKey = (spec: ActionSpec) =>
  `portifact-admin.attempt.${spec.action}.${JSON.stringify(spec.fixed)}`;

function savedAttempt(spec: ActionSpec): Attempt | null {
  try {
    const raw = sessionStorage.getItem(storageKey(spec));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Attempt>;
    if (typeof value.key !== "string" || typeof value.reason !== "string") return null;
    return {
      key: value.key,
      values: value.values && typeof value.values === "object" ? value.values : {},
      reason: value.reason,
      confirm: typeof value.confirm === "string" ? value.confirm : "",
    };
  } catch {
    return null;
  }
}

function keepAttempt(spec: ActionSpec, attempt: Attempt | null) {
  try {
    if (attempt) sessionStorage.setItem(storageKey(spec), JSON.stringify(attempt));
    else sessionStorage.removeItem(storageKey(spec));
  } catch {
    // Without storage the attempt is kept only while the page stays open.
  }
}

type Step =
  | { step: "form" }
  | { step: "review"; preview: AdminNoticePreview }
  | { step: "done"; result: AdminActionResult };

/** A button that opens one action's form, reviews it and runs it. */
export function ActionButton({
  spec,
  onDone,
  onUpdated,
}: {
  spec: ActionSpec;
  /** Reads the page again after a done action; focus comes back once it resolves. */
  onDone?: (() => Promise<void> | void) | undefined;
  /** Called once the page shows the action's effect, to announce it. */
  onUpdated?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [checked, setChecked] = useState(0);
  const opener = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const [values, setValues] = useState<Values>({});
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<Step>({ step: "form" });
  const [error, setError] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());
  /** The attempt kept for a retry, in memory too when session storage is unavailable. */
  const kept = useRef<Attempt | null>(null);
  /** Set after signing in again: the next render runs the kept attempt with its own values. */
  const [retry, setRetry] = useState(false);
  const signingIn = useRef<AbortController | null>(null);

  const fresh = () => {
    key.current = newKey();
    // A choice starts on its first option, as the form shows it.
    const initial: Values = {};
    for (const field of spec.fields) {
      if (field.kind === "select") initial[field.name] = field.options?.[0]?.value ?? "";
    }
    setValues({ ...initial, ...spec.initial });
    setReason("");
    setConfirm("");
    setState({ step: "form" });
    setError(null);
    setErrors({});
  };
  const start = () => {
    const attempt = kept.current ?? savedAttempt(spec);
    if (attempt) {
      // The same attempt, never a new key: a retry answers how it ended without running again.
      key.current = attempt.key;
      setValues(attempt.values);
      setReason(attempt.reason);
      setConfirm(attempt.confirm);
      setState({ step: "form" });
      setError({ kind: "unknown", message: "", resumed: true });
    } else {
      fresh();
    }
    setOpen(true);
  };
  const discard = () => {
    kept.current = null;
    keepAttempt(spec, null);
    fresh();
  };
  const close = () => {
    setOpen(false);
    if (state.step !== "done" || state.result.outcome !== "done") return;
    // The page keeps what it shows while it reads again; then focus returns to this button, or
    // to the actions when the new state turned it off, and the change is announced.
    void Promise.resolve(onDone?.()).then(() =>
      setTimeout(() => {
        const button = opener.current;
        if (button?.isConnected && !button.disabled) button.focus();
        else button?.closest<HTMLElement>("[data-action-bar]")?.focus();
        onUpdated?.();
      }, 0),
    );
  };
  const body = () => ({
    action: spec.action,
    ...spec.fixed,
    ...(spec.shape ? spec.shape(values) : plainFields(spec.fields, values)),
    key: key.current,
    reason,
  });
  const fail = (cause: unknown) => {
    const message = cause instanceof Error ? cause.message : "Something went wrong.";
    setError(
      cause instanceof ApiError && cause.code === "login_required"
        ? { kind: "login", message, signIn: "idle" }
        : { kind: "not_run", message },
    );
  };
  /** A run that failed: kept for a retry unless the server said it never ran. */
  const failRun = (cause: unknown) => {
    const code = cause instanceof ApiError ? cause.code : "";
    const login = code === "login_required";
    if (login || !NOT_RUN.has(code)) {
      const attempt = { key: key.current, values, reason, confirm };
      kept.current = attempt;
      keepAttempt(spec, attempt);
    }
    if (login || NOT_RUN.has(code)) {
      fail(cause);
      return;
    }
    setError({
      kind: "unknown",
      message: cause instanceof Error ? cause.message : "",
      resumed: false,
    });
  };

  // After a refused submit, focus moves to the first field the form marked, as the design system's
  // forms do, so its message is read with it.
  useEffect(() => {
    if (checked === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [checked]);

  const review = async (event: FormEvent) => {
    event.preventDefault();
    const found = formErrors(spec, values, reason);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setChecked((n) => n + 1);
      return;
    }
    setBusy(true);
    // An attempt whose outcome is unknown stays marked until it gets an answer or is discarded.
    setError((before) => (before?.kind === "unknown" ? before : null));
    try {
      const preview = await postJson("/api/actions/preview", body(), AdminNoticePreview);
      setState({ step: "review", preview });
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  };
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await postJson(
        "/api/actions",
        { ...body(), ...(confirm === "" ? {} : { confirm }) },
        AdminActionResult,
      );
      kept.current = null;
      keepAttempt(spec, null);
      setState({ step: "done", result });
    } catch (cause) {
      failRun(cause);
    } finally {
      setBusy(false);
    }
  };

  // Signing in again in this tab reloads the page: the form reopens with the kept attempt and
  // retries it, as it would after a popup. Both effects run once per trigger on purpose.
  useEffect(() => {
    if (!takeResume(storageKey(spec))) return;
    start();
    setRetry(true);
  }, []);
  useEffect(() => {
    if (!retry) return;
    setRetry(false);
    void run();
  }, [retry]);
  useEffect(() => () => signingIn.current?.abort(), []);

  const signIn = async () => {
    const attempt = { key: key.current, values, reason, confirm };
    kept.current = attempt;
    keepAttempt(spec, attempt);
    const controller = new AbortController();
    signingIn.current = controller;
    setError((before) => (before?.kind === "login" ? { ...before, signIn: "waiting" } : before));
    const outcome = await signInAgain(storageKey(spec), controller.signal);
    signingIn.current = null;
    if (outcome === "reloading") return;
    if (outcome === "signed_in") {
      setError(null);
      setRetry(true);
      return;
    }
    setError((before) => (before?.kind === "login" ? { ...before, signIn: outcome } : before));
  };

  const set = (name: string, value: string | boolean) => {
    setValues((before) => ({ ...before, [name]: value }));
    setErrors(({ [name]: _gone, ...rest }) => rest);
  };
  const expected = state.step === "review" ? state.preview.confirm : null;
  const formId = `action-${spec.action}-${spec.label.toLowerCase().replace(/[^a-z]+/g, "-")}`;

  const footer =
    state.step === "form" ? (
      <>
        <Button intent="secondary" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" form={formId} busy={busy}>
          Review
        </Button>
      </>
    ) : state.step === "review" ? (
      <>
        <Button intent="secondary" onClick={() => setState({ step: "form" })} disabled={busy}>
          Back
        </Button>
        <Button
          intent={spec.danger ? "danger" : "primary"}
          busy={busy}
          disabled={expected !== null && confirm !== expected}
          onClick={run}
        >
          {spec.label}
        </Button>
      </>
    ) : (
      <Button onClick={close}>Close</Button>
    );

  const nextPage =
    state.step === "done" && state.result.outcome === "done" ? (spec.next?.(values) ?? null) : null;
  const reasonId = useId();
  return (
    <>
      {spec.unavailable ? (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            ref={opener}
            intent={spec.danger ? "danger" : "secondary"}
            disabled
            aria-describedby={reasonId}
          >
            {spec.label}
          </Button>
          <span id={reasonId} className="text-sm text-text-muted">
            {spec.unavailable}
          </span>
        </span>
      ) : (
        <Button ref={opener} intent={spec.danger ? "danger" : "secondary"} onClick={start}>
          {spec.label}
        </Button>
      )}
      <Sheet
        open={open}
        title={spec.label}
        closeLabel="Close the form"
        onClose={close}
        footer={footer}
      >
        <div className="flex flex-col gap-4">
          {error?.kind === "unknown" ? (
            <Callout
              tone="error"
              title="Outcome unknown"
              action={
                error.resumed ? (
                  <Button intent="secondary" onClick={discard}>
                    Start a new attempt
                  </Button>
                ) : undefined
              }
            >
              {error.message ? <p>{error.message}</p> : null}
              <p className={error.message ? "mt-2" : undefined}>
                {error.resumed
                  ? "This is the earlier attempt whose outcome is unknown: it may have run."
                  : "The panel did not get a definite answer, so the action may have run."}{" "}
                Before starting a new attempt, check the <Link to="/log">admin log</Link> for a
                pending event of this action. Retrying sends this same attempt, which never runs
                twice.
              </p>
            </Callout>
          ) : error?.kind === "login" ? (
            <SignInAgain
              problem={error}
              onSignIn={() => void signIn()}
              onCancel={() => signingIn.current?.abort()}
            />
          ) : error ? (
            <Callout tone="error" title="The action did not run">
              <p>{error.message}</p>
            </Callout>
          ) : null}
          {state.step === "form" ? (
            <form
              ref={formRef}
              id={formId}
              noValidate
              onSubmit={review}
              className="flex flex-col gap-4"
            >
              <p className="text-sm text-text-muted">{spec.description}</p>
              {spec.fields.map((field) => (
                <Field
                  key={field.name}
                  field={field}
                  value={values[field.name]}
                  error={errors[field.name]}
                  onChange={(value) => set(field.name, value)}
                />
              ))}
              <Counted value={reason} max={REASON_MAX}>
                <TextArea
                  label="Reason (admin log only)"
                  description="Why you are doing this. Kept in the admin log, with any email address masked, and never sent to anyone."
                  compact
                  required
                  maxLength={REASON_MAX}
                  value={reason}
                  error={errors.reason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    setErrors(({ reason: _gone, ...rest }) => rest);
                  }}
                />
              </Counted>
            </form>
          ) : null}
          {state.step === "review" ? (
            <Review
              label={spec.label}
              filled={filledFields(spec, values)}
              reason={reason.trim()}
              preview={state.preview}
              confirm={confirm}
              onConfirm={setConfirm}
              danger={spec.danger === true}
            />
          ) : null}
          {state.step === "done" ? <Outcome result={state.result} next={nextPage} /> : null}
        </div>
      </Sheet>
    </>
  );
}

/** A text field with its limit, and a counter under it of the characters used. */
function Counted({ value, max, children }: { value: string; max: number; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      {children}
      <p className="text-xs text-text-muted tabular-nums">
        {count(value.length)} of {count(max)} characters
      </p>
    </div>
  );
}

function Field({
  field,
  value,
  error,
  onChange,
}: {
  field: FieldSpec;
  value: string | boolean | undefined;
  error: string | undefined;
  onChange(value: string | boolean): void;
}) {
  const text = typeof value === "string" ? value : "";
  switch (field.kind) {
    case "textarea": {
      const area = (
        <TextArea
          label={field.label}
          description={field.description}
          compact
          required={field.required}
          maxLength={field.maxLength}
          value={text}
          error={error}
          onChange={(event) => onChange(event.target.value)}
        />
      );
      return field.maxLength === undefined ? (
        area
      ) : (
        <Counted value={text} max={field.maxLength}>
          {area}
        </Counted>
      );
    }
    case "select":
      return (
        <Select
          label={field.label}
          description={field.description}
          error={error}
          value={text}
          options={field.options ?? []}
          onChange={onChange}
        />
      );
    case "checkbox":
      return (
        <Checkbox
          label={field.label}
          description={field.description}
          checked={value === true}
          onChange={(event) => onChange(event.target.checked)}
        />
      );
    case "date":
      return (
        <TextInput
          label={field.label}
          description={field.description ?? "A UTC date, written as YYYY-MM-DD."}
          required={field.required}
          placeholder="YYYY-MM-DD"
          autoComplete="off"
          spellCheck={false}
          value={text}
          error={error}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    default:
      return (
        <TextInput
          label={field.label}
          description={field.description}
          required={field.required}
          maxLength={field.maxLength}
          inputMode={field.kind === "number" ? "numeric" : undefined}
          value={text}
          error={error}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}

function Review({
  label,
  filled,
  reason,
  preview,
  confirm,
  onConfirm,
  danger,
}: {
  label: string;
  filled: { term: string; detail: string }[];
  reason: string;
  preview: AdminNoticePreview;
  confirm: string;
  onConfirm(value: string): void;
  danger: boolean;
}) {
  const text = (value: string) => <span className="break-words whitespace-pre-wrap">{value}</span>;
  const headingId = useId();
  return (
    <>
      <section aria-labelledby={headingId} className="flex flex-col gap-2">
        <h3 id={headingId} className="text-sm font-semibold">
          What will run
        </h3>
        <DetailList
          items={[
            { term: "Action", detail: label },
            ...(preview.target !== null
              ? [
                  {
                    term: "Target",
                    detail: <code className="break-all font-mono text-sm">{preview.target}</code>,
                  },
                ]
              : []),
            ...filled.map((item) => ({ term: item.term, detail: text(item.detail) })),
            { term: "Reason (admin log only)", detail: text(reason) },
          ]}
        />
      </section>
      {preview.notices.length === 0 ? (
        <p className="text-sm text-text-muted">Nobody is emailed by this action.</p>
      ) : (
        <>
          <p className="text-sm">
            This action emails the notices below. The fixed parts reach each person in their own
            language; your facts and ground travel as written.
          </p>
          {preview.notices.map((notice) => (
            <section
              key={notice.audience}
              aria-label={AUDIENCES[notice.audience]}
              className="rounded-md border border-border p-3"
            >
              <h3 className="text-sm font-semibold">{AUDIENCES[notice.audience]}</h3>
              <p className="mt-1 text-sm">Subject: {notice.subject}</p>
              <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap text-xs">
                {notice.text}
              </pre>
            </section>
          ))}
        </>
      )}
      {preview.confirm !== null ? (
        <div className="flex flex-col gap-3">
          <CopyField
            label="Keyword"
            value={preview.confirm}
            copyLabel="Copy keyword"
            copiedLabel="Copied"
          />
          <TextInput
            label={`Type ${preview.confirm} to confirm`}
            description={
              danger ? "This affects someone else and may not be undone." : "This is recorded."
            }
            autoComplete="off"
            spellCheck={false}
            value={confirm}
            onChange={(event) => onConfirm(event.target.value)}
          />
        </div>
      ) : null}
    </>
  );
}

const SIGN_IN_NOTES: Record<"cancelled" | "timeout" | "still_old", string> = {
  cancelled: "Signing in was cancelled. The attempt is kept; sign in again to retry it.",
  timeout: "The sign-in did not finish in five minutes. The attempt is kept; try again.",
  still_old:
    "Access gave back the earlier sign-in, so actions are still refused. Sign out of Access entirely below, sign in, and open this form again: the attempt is kept.",
};

/** An action refused for an old sign-in: sign in again in a popup, then the attempt retries. */
function SignInAgain({
  problem,
  onSignIn,
  onCancel,
}: {
  problem: Extract<Problem, { kind: "login" }>;
  onSignIn(): void;
  onCancel(): void;
}) {
  const waiting = problem.signIn === "waiting";
  const note =
    problem.signIn === "cancelled" || problem.signIn === "timeout" || problem.signIn === "still_old"
      ? SIGN_IN_NOTES[problem.signIn]
      : null;
  return (
    <Callout
      tone="error"
      title="Sign in again to act"
      action={
        waiting ? (
          <Button intent="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : (
          <Button onClick={onSignIn}>Sign in again</Button>
        )
      }
    >
      <p>
        Actions need a sign-in from the last hour. Sign in again in a small window: this form stays
        as it is and runs this same attempt as soon as you are back.
      </p>
      {waiting ? (
        <p className="mt-2" role="status">
          Waiting for the sign-in window to finish.
        </p>
      ) : null}
      {note ? <p className="mt-2">{note}</p> : null}
      {problem.signIn === "still_old" ? (
        <p className="mt-2">
          <a href={ACCESS_LOGOUT}>Sign out of Cloudflare Access</a>
        </p>
      ) : null}
    </Callout>
  );
}

function Outcome({
  result,
  next,
}: {
  result: AdminActionResult;
  next: { to: string; label: string } | null;
}) {
  const done = result.outcome === "done";
  return (
    <>
      <Callout
        tone={done ? "success" : "error"}
        title={done ? "Done" : result.outcome === "refused" ? "Refused" : "Failed"}
      >
        {result.replayed
          ? "This attempt had already run; it was not run again."
          : "The admin log records it with this outcome."}
        {next ? (
          <p className="mt-2">
            <Link to={next.to}>{next.label}</Link>
          </p>
        ) : null}
      </Callout>
      {result.output ? (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-border p-3 text-xs">
          {result.output}
        </pre>
      ) : null}
    </>
  );
}

/** Actions in their groups' order, those that fit the target's state first in each group. */
export function grouped(specs: ActionSpec[]): { group: string | null; specs: ActionSpec[] }[] {
  const groups: { group: string | null; specs: ActionSpec[] }[] = [];
  for (const spec of specs) {
    const name = spec.group ?? null;
    let found = groups.find((item) => item.group === name);
    if (!found) {
      found = { group: name, specs: [] };
      groups.push(found);
    }
    found.specs.push(spec);
  }
  for (const item of groups) {
    item.specs = [
      ...item.specs.filter((spec) => !spec.unavailable),
      ...item.specs.filter((spec) => spec.unavailable),
    ];
  }
  return groups;
}

function ActionRow({
  specs,
  onDone,
  onUpdated,
}: {
  specs: ActionSpec[];
  onDone?: (() => Promise<void> | void) | undefined;
  onUpdated(): void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {specs.map((spec) => (
        <ActionButton
          key={`${spec.action}:${spec.label}`}
          spec={spec}
          onDone={onDone}
          onUpdated={onUpdated}
        />
      ))}
    </div>
  );
}

/**
 * The action buttons, inside a page's "Actions" panel: in named groups when the specs have them,
 * each group's fitting actions first. The polite region says "Updated" once the page shows what a
 * done action changed.
 */
export function ActionBar({
  specs,
  onDone,
}: {
  specs: ActionSpec[];
  onDone?: (() => Promise<void> | void) | undefined;
}) {
  const [message, setMessage] = useState("");
  const announce = () => {
    // A new text each time, so a second "Updated" is announced too.
    setMessage((before) => (before === "Updated" ? "Updated." : "Updated"));
  };
  const groups = grouped(specs);
  return (
    <div data-action-bar tabIndex={-1} className="flex flex-col gap-4 focus:outline-none">
      <LiveRegion message={message} />
      {groups.map((item) =>
        item.group === null ? (
          <ActionRow key="actions" specs={item.specs} onDone={onDone} onUpdated={announce} />
        ) : (
          <div key={item.group} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{item.group}</h3>
            <ActionRow specs={item.specs} onDone={onDone} onUpdated={announce} />
          </div>
        ),
      )}
    </div>
  );
}
