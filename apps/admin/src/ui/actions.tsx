// The panel's actions (decision 0030, second delivery). Each one is a form in a sheet with three
// steps: the form and a reason; the review, which shows the exact notice the action would email
// (rendered by the server from the jobs Worker's own templates) and asks for the target typed
// again when the action harms or notifies someone; and the operator tool's own answer. The key
// is made once per opened form, so a retried request never runs the action twice. An action
// refused for an old sign-in sends the operator through Cloudflare Access again.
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
  Select,
  type SelectOption,
  Sheet,
  TextArea,
  TextInput,
} from "@portifact/ui";
import { type FormEvent, useRef, useState } from "react";
import { ApiError, postJson } from "./api.ts";

type FieldKind = "text" | "textarea" | "select" | "checkbox" | "number";

export interface FieldSpec {
  name: string;
  label: string;
  kind: FieldKind;
  options?: readonly SelectOption[];
  required?: boolean;
  description?: string;
}

type Values = Record<string, string | boolean>;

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
  /** Builds the fields the contract expects, when the form's values need reshaping. */
  shape?(values: Values): Record<string, unknown>;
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
  data_authors: "Signed-in authors of its data, only those the decision names",
  reporter: "The reporter",
};

function newKey(): string {
  return `k_${crypto.randomUUID().replaceAll("-", "")}`;
}

type Step =
  | { step: "form" }
  | { step: "review"; preview: AdminNoticePreview }
  | { step: "done"; result: AdminActionResult };

/** A button that opens one action's form, reviews it and runs it. */
export function ActionButton({
  spec,
  onDone,
}: {
  spec: ActionSpec;
  onDone?: (() => void) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Values>({});
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [state, setState] = useState<Step>({ step: "form" });
  const [error, setError] = useState<{ message: string; login: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());

  const start = () => {
    key.current = newKey();
    // A choice starts on its first option, as the form shows it.
    const initial: Values = {};
    for (const field of spec.fields) {
      if (field.kind === "select") initial[field.name] = field.options?.[0]?.value ?? "";
    }
    setValues(initial);
    setReason("");
    setConfirm("");
    setState({ step: "form" });
    setError(null);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    if (state.step === "done" && state.result.outcome === "done") onDone?.();
  };
  const body = () => ({
    action: spec.action,
    ...spec.fixed,
    ...(spec.shape ? spec.shape(values) : plainFields(spec.fields, values)),
    key: key.current,
    reason,
  });
  const fail = (cause: unknown) => {
    setError({
      message: cause instanceof Error ? cause.message : "Something went wrong.",
      login: cause instanceof ApiError && cause.code === "login_required",
    });
  };

  const review = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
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
      setState({ step: "done", result });
    } catch (cause) {
      fail(cause);
    } finally {
      setBusy(false);
    }
  };

  const set = (name: string, value: string | boolean) =>
    setValues((before) => ({ ...before, [name]: value }));
  const expected = state.step === "review" ? state.preview.confirm : null;
  const formId = `action-${spec.action}`;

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

  return (
    <>
      <Button intent={spec.danger ? "danger" : "secondary"} onClick={start}>
        {spec.label}
      </Button>
      <Sheet
        open={open}
        title={spec.label}
        closeLabel="Close the form"
        onClose={close}
        footer={footer}
      >
        <div className="flex flex-col gap-4">
          {error ? (
            <Callout
              tone="error"
              title={error.login ? "Sign in again to act" : "The action did not run"}
            >
              <p>{error.message}</p>
              {error.login ? (
                <p className="mt-2">
                  <a href="/cdn-cgi/access/logout">Sign out of Cloudflare Access</a>, then open this
                  page again: Access asks you to sign in and issues a new token. Reading keeps
                  working meanwhile.
                </p>
              ) : null}
            </Callout>
          ) : null}
          {state.step === "form" ? (
            <form id={formId} onSubmit={review} className="flex flex-col gap-4">
              <p className="text-sm text-text-muted">{spec.description}</p>
              {spec.fields.map((field) => (
                <Field
                  key={field.name}
                  field={field}
                  value={values[field.name]}
                  onChange={(value) => set(field.name, value)}
                />
              ))}
              <TextArea
                label="Reason"
                description="Why you are doing this. Kept in the admin log, with any email address masked."
                compact
                required
                maxLength={500}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </form>
          ) : null}
          {state.step === "review" ? (
            <Review
              preview={state.preview}
              confirm={confirm}
              onConfirm={setConfirm}
              danger={spec.danger === true}
            />
          ) : null}
          {state.step === "done" ? <Outcome result={state.result} /> : null}
        </div>
      </Sheet>
    </>
  );
}

function Field({
  field,
  value,
  onChange,
}: {
  field: FieldSpec;
  value: string | boolean | undefined;
  onChange(value: string | boolean): void;
}) {
  const text = typeof value === "string" ? value : "";
  switch (field.kind) {
    case "textarea":
      return (
        <TextArea
          label={field.label}
          description={field.description}
          compact
          required={field.required}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case "select":
      return (
        <Select
          label={field.label}
          description={field.description}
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
    default:
      return (
        <TextInput
          label={field.label}
          description={field.description}
          required={field.required}
          inputMode={field.kind === "number" ? "numeric" : undefined}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}

function Review({
  preview,
  confirm,
  onConfirm,
  danger,
}: {
  preview: AdminNoticePreview;
  confirm: string;
  onConfirm(value: string): void;
  danger: boolean;
}) {
  return (
    <>
      {preview.notices.length === 0 ? (
        <p className="text-sm">Nobody is emailed by this action.</p>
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
      ) : null}
    </>
  );
}

function Outcome({ result }: { result: AdminActionResult }) {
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
      </Callout>
      {result.output ? (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-md border border-border p-3 text-xs">
          {result.output}
        </pre>
      ) : null}
    </>
  );
}

/** A row of action buttons, inside a page's "Actions" panel. */
export function ActionBar({
  specs,
  onDone,
}: {
  specs: ActionSpec[];
  onDone?: (() => void) | undefined;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {specs.map((spec) => (
        <ActionButton key={`${spec.action}:${spec.label}`} spec={spec} onDone={onDone} />
      ))}
    </div>
  );
}
