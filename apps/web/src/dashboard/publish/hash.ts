// SHA-256 of a Blob. The browser's own hash is several times faster but takes the bytes whole, so
// only blobs within a size are read into one buffer; larger ones are read and hashed in chunks.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";

/**
 * The largest blob `sha256OfBlob` reads whole. Its callers check up to four files at a time, so
 * they hold at most 64 MiB for it.
 */
export const WHOLE_BLOB_BYTES = 16 * 1024 * 1024;

/** Whether the browser can hash natively: only in a secure context, which plain HTTP is not. */
export function hashesNatively(): boolean {
  return globalThis.crypto?.subtle !== undefined;
}

/** Hashes natively, holding the whole blob in memory meanwhile. */
export async function sha256OfWholeBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return bytesToHex(new Uint8Array(digest));
}

export async function sha256OfBlob(blob: Blob): Promise<string> {
  if (blob.size <= WHOLE_BLOB_BYTES && hashesNatively()) return sha256OfWholeBlob(blob);
  const hash = sha256.create();
  const reader = blob.stream().getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }
  return bytesToHex(hash.digest());
}
