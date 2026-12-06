// The panel's calls to its own API. Every answer is parsed with the contract's schema, so a
// field the server does not promise never reaches a screen.
import { AdminError } from "@portifact/contracts/admin";

interface Schema<T> {
  parse(value: unknown): T;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The error's code, such as `login_required`; empty when the body had none. */
    readonly code = "",
  ) {
    super(message);
  }
}

async function read<T>(response: Response, schema: Schema<T>): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = AdminError.safeParse(body);
    throw new ApiError(
      response.status,
      parsed.success ? parsed.data.error.message : "Something went wrong.",
      parsed.success ? parsed.data.error.code : "",
    );
  }
  return schema.parse(body);
}

export async function getJson<T>(path: string, schema: Schema<T>): Promise<T> {
  return read(await fetch(path, { headers: { accept: "application/json" } }), schema);
}

/** A searchable list: the search goes in the body, never in a URL. */
export async function postJson<T>(path: string, body: unknown, schema: Schema<T>): Promise<T> {
  return read(
    await fetch(path, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    schema,
  );
}

/** A list path with its filters and cursor; empty values are left out. */
export function listPath(base: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}
