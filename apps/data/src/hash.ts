// The documents object's SHA-256: native and synchronous, so a command still awaits nothing
// (`crypto.subtle.digest` is asynchronous). The domain's `sha256Hex` in JavaScript took most of the
// Worker's 200 ms of CPU on the largest bulk writes (decision 0026, "The request hash").
// `node:crypto` is why the Worker sets `nodejs_compat`.
import { createHash } from "node:crypto";

export function nativeSha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
