// Presigned R2 uploads and downloads (plan section 9). The client sends each new object straight
// to R2's S3 endpoint, so large files never pass through the Worker. An upload URL signs the exact
// size and SHA-256, so R2 rejects any other bytes, and the object key is immutable per content.
// Objects over the multipart threshold get one URL per part, each signing the part's size; the
// commit rehashes the assembled object. A download URL reads one object for a few minutes, after
// the API checked who may download it.
import { AwsClient } from "aws4fetch";

/** Upload URLs are short-lived; the client can ask for fresh ones while the upload is open. */
export const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/**
 * Download links are shorter-lived still: they outlive no access check by more than this. The
 * dashboard replaces them after `LINK_USE_MS` (apps/web, publish/download.ts), which must be less.
 */
export const DOWNLOAD_URL_TTL_SECONDS = 5 * 60;

export interface PresignedUpload {
  url: string;
  headers: Record<string, string>;
  expiresAt: number;
}

export interface PresignedDownload {
  url: string;
  expiresAt: number;
}

export interface Presigner {
  presignPut(key: string, size: number, sha256Hex: string, now: number): Promise<PresignedUpload>;
  /**
   * One part of a multipart upload (S3 UploadPart). Only its size is signed: the server does not
   * know the bytes of a part, so the commit rehashes the assembled object instead.
   */
  presignPart(
    key: string,
    uploadId: string,
    partNumber: number,
    size: number,
    now: number,
  ): Promise<PresignedUpload>;
  presignGet(key: string, now: number, options?: DownloadOptions): Promise<PresignedDownload>;
}

/**
 * What a download link makes R2 answer: the `Content-Disposition` (always an attachment) and,
 * for a comment attachment (decision 0029), the type its bytes showed.
 */
export interface DownloadOptions {
  disposition?: string;
  contentType?: string;
}

/**
 * The S3 endpoint of a bucket: `https://<account>.r2.cloudflarestorage.com`, or for a bucket in a
 * jurisdiction `https://<account>.<jurisdiction>.r2.cloudflarestorage.com` (a jurisdiction's
 * endpoint reaches only its own buckets, Cloudflare's R2 data location documentation).
 */
export function storageEndpoint(accountId: string, jurisdiction?: string | undefined): string {
  return jurisdiction
    ? `https://${accountId}.${jurisdiction}.r2.cloudflarestorage.com`
    : `https://${accountId}.r2.cloudflarestorage.com`;
}

export interface R2Credentials {
  accountId: string;
  bucket: string;
  /** The bucket's jurisdiction (`eu`), whose S3 endpoint is its own host; none for the default. */
  jurisdiction?: string | undefined;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Base64 of the raw digest, the form `x-amz-checksum-sha256` takes. */
export function checksumHeader(sha256Hex: string): string {
  let binary = "";
  for (let i = 0; i < sha256Hex.length; i += 2) {
    binary += String.fromCharCode(Number.parseInt(sha256Hex.slice(i, i + 2), 16));
  }
  return btoa(binary);
}

export function r2Presigner(credentials: R2Credentials): Presigner {
  const client = new AwsClient({
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    service: "s3",
    region: "auto",
  });
  const endpoint = `${storageEndpoint(credentials.accountId, credentials.jurisdiction)}/${credentials.bucket}`;
  const objectUrl = (key: string) =>
    new URL(`${endpoint}/${key.split("/").map(encodeURIComponent).join("/")}`);
  const amzDate = (now: number) => new Date(now).toISOString().replace(/[:-]|\.\d{3}/g, "");
  return {
    async presignPut(key, size, sha256Hex, now) {
      const url = objectUrl(key);
      url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
      const headers = {
        "content-length": String(size),
        "x-amz-checksum-sha256": checksumHeader(sha256Hex),
      };
      const signed = await client.sign(url.toString(), {
        method: "PUT",
        headers,
        aws: {
          signQuery: true,
          // Size and checksum are signed, so an upload with other bytes is refused by R2.
          allHeaders: true,
          datetime: amzDate(now),
        },
      });
      return { url: signed.url, headers, expiresAt: now + UPLOAD_URL_TTL_SECONDS * 1000 };
    },
    async presignPart(key, uploadId, partNumber, size, now) {
      const url = objectUrl(key);
      url.searchParams.set("partNumber", String(partNumber));
      url.searchParams.set("uploadId", uploadId);
      url.searchParams.set("X-Amz-Expires", String(UPLOAD_URL_TTL_SECONDS));
      const headers = { "content-length": String(size) };
      const signed = await client.sign(url.toString(), {
        method: "PUT",
        headers,
        aws: { signQuery: true, allHeaders: true, datetime: amzDate(now) },
      });
      return { url: signed.url, headers, expiresAt: now + UPLOAD_URL_TTL_SECONDS * 1000 };
    },
    async presignGet(key, now, options) {
      const url = objectUrl(key);
      url.searchParams.set("X-Amz-Expires", String(DOWNLOAD_URL_TTL_SECONDS));
      // Served as an opaque download, whatever the stored content type, if opened in a browser.
      url.searchParams.set("response-content-disposition", options?.disposition ?? "attachment");
      if (options?.contentType) url.searchParams.set("response-content-type", options.contentType);
      const signed = await client.sign(url.toString(), {
        method: "GET",
        aws: { signQuery: true, datetime: amzDate(now) },
      });
      return { url: signed.url, expiresAt: now + DOWNLOAD_URL_TTL_SECONDS * 1000 };
    },
  };
}
