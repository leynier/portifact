// The owner document API of artifact data (decision 0026, delivery 5): the plan's per-artifact
// limits, and the shapes the API, the MCP tools, the CLI and the dashboard share. The object's own
// shapes are `./artifact-data.ts`; these wrap them for an artifact named by its ID.
import { z } from "zod";
import {
  ARTIFACT_DATA,
  BulkCreate,
  BulkReplace,
  CollectionDeclaration,
  CollectionInfo,
  CollectionMode,
  CollectionName,
  DataCount,
  DataQuery,
  DataWriters,
  DayCounters,
  DocumentId,
  ExportCursor,
  FieldName,
  MAX_COLLECTIONS,
  StoredDocument,
} from "./artifact-data.ts";
import { ArtifactId, ArtifactIdArg } from "./core.ts";
import { IdempotencyKey } from "./publishing.ts";

/** `POST /api/v1/artifacts/:id/data/collections`: declares a collection or adds indexed fields. */
export const DataCollectionDeclare = CollectionDeclaration;
export type DataCollectionDeclare = z.infer<typeof DataCollectionDeclare>;

/** What a declaration answers: the collection as declared, and how many fields still build. */
export const DataCollectionView = z.object({
  collection: CollectionInfo,
  building: z.number().int().min(0),
});
export type DataCollectionView = z.infer<typeof DataCollectionView>;

/** `PUT /api/v1/artifacts/:id/data/writers`: who may write from the page. */
export const DataWritersUpdate = z.strictObject({ writers: DataWriters });
export type DataWritersUpdate = z.infer<typeof DataWritersUpdate>;

/**
 * Who may write from the page, as the owner side reads it: the setting, and whether anonymous
 * writing works now. `anonymous` is `available` while the setting is `anyone` and the owner's plan
 * and policy allow it (the artifact must also be public), `plan_required` or `policy_refused`
 * when they do not (the setting is then kept but grants nobody), or `off` with `signed_in`.
 */
export const DataWritersView = z.object({
  artifactId: ArtifactId,
  writers: DataWriters,
  anonymous: z.enum(["available", "off", "plan_required", "policy_refused"]),
});
export type DataWritersView = z.infer<typeof DataWritersView>;

/** `GET /api/v1/artifacts/:id/data`: the artifact's collections and today's counters. */
export const DataDescriptionView = z.object({
  artifactId: ArtifactId,
  /** False when no durable write ever bound the artifact's data: nothing has been stored. */
  exists: z.boolean(),
  generation: z.number().int().min(0),
  revision: z.number().int().min(0),
  collections: z.array(CollectionInfo).max(MAX_COLLECTIONS),
  today: DayCounters,
  /** The plan's per-artifact limits the counters are measured against. */
  limits: z.object({
    bytesPerArtifact: z.number().int(),
    documentBytes: z.number().int(),
    documentsPerCollection: z.number().int(),
    collections: z.number().int(),
    indexedFields: z.number().int(),
    rowsReadPerDay: z.number().int(),
    rowsWrittenPerDay: z.number().int(),
    cleanupRowsPerDay: z.number().int(),
    exportRowsPerDay: z.number().int(),
    liveMessagesPerDay: z.number().int(),
    connectionsPerArtifact: z.number().int(),
  }),
  /** Live updates: connections open now and messages sent today (delivery 7). */
  live: z.object({
    connections: z.number().int().min(0),
    messagesToday: z.number().int().min(0),
  }),
  /** The bytes the object last reported (documents and control records). */
  storedBytes: z.number().int().min(0),
  /** Who may write from the page (delivery 9); `signed_in` before any choice. */
  writers: DataWriters.default("signed_in"),
});
export type DataDescriptionView = z.infer<typeof DataDescriptionView>;

/** A document as the owner side reads it: its body's fields and the server fields. */
export const DataDocumentView = StoredDocument;
export type DataDocumentView = z.infer<typeof DataDocumentView>;

/** A document body: a JSON object. */
export const DataDocumentBody = z.record(z.string(), z.unknown());
export type DataDocumentBody = z.infer<typeof DataDocumentBody>;

/** A page of a query: up to `caps.pageDocuments` documents and the cursor of the next page. */
export const DataQueryPage = z.object({
  documents: z.array(DataDocumentView).max(ARTIFACT_DATA.caps.pageDocuments),
  next: z.string().nullable(),
});
export type DataQueryPage = z.infer<typeof DataQueryPage>;

/** `GET /api/v1/artifacts/:id/data/collections/:collection/documents` as query parameters. */
export const DataQueryParams = z.strictObject({
  equalsField: z.union([z.literal("_by"), FieldName]).optional(),
  equalsValue: z.string().max(1024).optional(),
  createdOp: z.enum(["gt", "gte", "lt", "lte"]).optional(),
  createdValue: z.coerce.number().int().min(0).optional(),
  order: z.enum(["created", "-created"]).optional(),
  limit: z.coerce.number().int().min(1).max(ARTIFACT_DATA.caps.pageDocuments).optional(),
  after: z.string().min(1).max(512).optional(),
});
export type DataQueryParams = z.infer<typeof DataQueryParams>;

/** A query value from a query string: a number or a boolean when it reads as one. */
export function queryValue(text: string): string | number | boolean {
  if (text === "true") return true;
  if (text === "false") return false;
  if (/^-?(0|[1-9][0-9]{0,14})(\.[0-9]{1,6})?$/.test(text)) return Number(text);
  return text;
}

/** Builds the object's query from a collection and the query string's parameters. */
export function dataQueryOf(collection: string, params: DataQueryParams): DataQuery {
  return DataQuery.parse({
    collection,
    ...(params.equalsField !== undefined
      ? { equals: { field: params.equalsField, value: queryValue(params.equalsValue ?? "") } }
      : {}),
    ...(params.createdOp !== undefined
      ? { created: { op: params.createdOp, value: params.createdValue ?? 0 } }
      : {}),
    ...(params.order !== undefined ? { order: params.order } : {}),
    ...(params.limit !== undefined ? { limit: params.limit } : {}),
    ...(params.after !== undefined ? { after: params.after } : {}),
  });
}

/** `POST .../documents/bulk-delete`: up to `caps.bulkDocuments` distinct IDs, all or nothing. */
export const DataBulkRemove = z.strictObject({
  ids: z
    .array(DocumentId)
    .min(1)
    .max(ARTIFACT_DATA.caps.bulkDocuments)
    .refine((ids) => new Set(ids).size === ids.length, "Repeated document ID"),
});
export type DataBulkRemove = z.infer<typeof DataBulkRemove>;

/** `POST .../documents/bulk`: up to `caps.bulkDocuments` bodies, all or nothing. */
export const DataBulkCreate = BulkCreate.omit({ collection: true });
export type DataBulkCreate = z.infer<typeof DataBulkCreate>;

/** `PUT .../documents/bulk`: up to `caps.bulkDocuments` distinct IDs with their new bodies. */
export const DataBulkReplace = BulkReplace.omit({ collection: true }).refine(
  (input) => new Set(input.documents.map((item) => item.id)).size === input.documents.length,
  "Repeated document ID",
);
export type DataBulkReplace = z.infer<typeof DataBulkReplace>;

export const DataBulkCreated = z.object({ ids: z.array(DocumentId) });
export const DataBulkReplaced = z.object({ replaced: z.number().int().min(0) });
export const DataBulkRemoved = z.object({ removed: z.number().int().min(0) });
export const DataDocumentRemoved = z.object({ id: DocumentId });

/** `GET .../data/count`: a collection's count, one author's, or one built indexed value's. */
export const DataCountParams = z.strictObject({
  collection: CollectionName,
  by: z.string().min(1).max(80).optional(),
  equalsField: FieldName.optional(),
  equalsValue: z.string().max(1024).optional(),
});
export type DataCountParams = z.infer<typeof DataCountParams>;

export function dataCountOf(params: DataCountParams): DataCount {
  return DataCount.parse({
    collection: params.collection,
    ...(params.by !== undefined ? { by: params.by } : {}),
    ...(params.equalsField !== undefined
      ? { equals: { field: params.equalsField, value: queryValue(params.equalsValue ?? "") } }
      : {}),
  });
}

export const DataCountView = z.object({ documents: z.number().int().min(0) });
export type DataCountView = z.infer<typeof DataCountView>;

/** One exported document: the server fields and the body's stored JSON text, unparsed. */
export const DataExportDocument = z.object({
  collection: CollectionName,
  id: DocumentId,
  by: z.string().min(1),
  editedBy: z.string().min(1).nullable(),
  created: z.number().int().min(0),
  updated: z.number().int().min(0),
  /** The body exactly as stored, as JSON text: the file splices it in unchanged. */
  body: z.string(),
});
export type DataExportDocument = z.infer<typeof DataExportDocument>;

/**
 * `GET /api/v1/artifacts/:id/data/export`: one page in primary key order. The first page (no
 * cursor) also carries what the file's header needs: the generation and every collection.
 */
export const DataExportPageView = z.object({
  artifactId: ArtifactId,
  revision: z.number().int().min(0),
  rows: z.array(DataExportDocument).max(ARTIFACT_DATA.caps.exportRows),
  /** The cursor of the next page, as `collection/id`, or null on the last page. */
  next: z.string().nullable(),
  header: z
    .object({
      generation: z.number().int().min(0),
      /** The revision the description of the collections saw: the file's header revision. */
      revision: z.number().int().min(0),
      collections: z.array(
        z.object({
          name: CollectionName,
          mode: CollectionMode,
          uniqueKey: FieldName.nullable(),
          indexed: z.array(FieldName),
        }),
      ),
    })
    .nullable(),
});
export type DataExportPageView = z.infer<typeof DataExportPageView>;

/** An export cursor as a query parameter: `collection/id`. */
export function exportCursorText(cursor: ExportCursor | null): string | null {
  return cursor === null ? null : `${cursor.collection}/${cursor.id}`;
}

export function parseExportCursor(text: string | undefined): ExportCursor | null | undefined {
  if (text === undefined || text === "") return null;
  const [collection, id, ...rest] = text.split("/");
  const parsed = ExportCursor.safeParse({ collection, id });
  return rest.length === 0 && parsed.success ? parsed.data : undefined;
}

// MCP tool inputs: the API's inputs with the artifact named. Changes take an optional
// idempotency key (the API's `Idempotency-Key`): the same key retried answers the same result.

const OnArtifact = { artifactId: ArtifactIdArg };
const collectionArg = CollectionName.describe(
  "The collection's name (a lowercase letter, then up to 31 lowercase letters, digits or _), as describe_artifact_data lists it.",
);
const OnCollection = { ...OnArtifact, collection: collectionArg };
const Retry = {
  idempotencyKey: IdempotencyKey.optional().describe(
    "A unique string such as a UUID (8 to 128 letters, digits, '.', '_', ':' or '-') for this change. Retrying with the same key and arguments returns the first result instead of applying it twice.",
  ),
};
const documentIdArg = DocumentId.describe(
  "The document's _id: 16 letters, digits, _ or -, as a query or create returned it.",
);
const bodyArg = DataDocumentBody.describe(
  "The document's body: a JSON object of the fields to store. Fields starting with _ are the server's and cannot be set.",
);
const confirmArg = z
  .literal(true)
  .describe("true, sent only after the user explicitly confirmed this deletion.");
const equalsFieldArg = <T extends z.ZodType>(shape: T): T =>
  shape.describe(
    'With equalsValue: filter on one field, _by (who created the document, "owner" for the owner side) or an indexed field that is built.',
  );
const equalsValueArg = z
  .string()
  .max(1024)
  .optional()
  .describe(
    "The value equalsField must have, as text: true, false and numbers are compared as such.",
  );

export const DescribeDataInput = z.object(OnArtifact);
export type DescribeDataInput = z.infer<typeof DescribeDataInput>;
export const DeclareDataCollectionInput = z.object({
  ...OnArtifact,
  name: CollectionName.describe(
    "The collection's name: a lowercase letter, then up to 31 lowercase letters, digits or _.",
  ),
  mode: CollectionDeclaration.shape.mode.describe(
    "What the page's visitors may do: own (each reads and changes only their own documents), append (everyone reads, each adds and changes their own), read (everyone reads, only the owner side writes) or shared (every writer may change any document). Fixed once declared.",
  ),
  uniqueKey: CollectionDeclaration.shape.uniqueKey.describe(
    "Optional: a body field whose value must be unique in the collection. Fixed once declared.",
  ),
  indexed: CollectionDeclaration.shape.indexed.describe(
    "Optional: body fields to index so queries and counts can filter on them; fields can only be added, and build_data_indexes builds them.",
  ),
  ...Retry,
});
export type DeclareDataCollectionInput = z.infer<typeof DeclareDataCollectionInput>;
export const BuildDataIndexesInput = z.object({ ...OnArtifact, ...Retry });
export type BuildDataIndexesInput = z.infer<typeof BuildDataIndexesInput>;
export const GetDataDocumentInput = z.object({ ...OnCollection, id: documentIdArg });
export type GetDataDocumentInput = z.infer<typeof GetDataDocumentInput>;
export const QueryDataInput = z.object({
  ...OnCollection,
  equalsField: equalsFieldArg(DataQueryParams.shape.equalsField),
  equalsValue: equalsValueArg,
  createdOp: DataQueryParams.shape.createdOp.describe(
    "With createdValue: keep documents created gt, gte, lt or lte that time.",
  ),
  createdValue: DataQueryParams.shape.createdValue.describe(
    "A time in milliseconds since 1970 (UTC), compared with each document's _created.",
  ),
  order: DataQueryParams.shape.order.describe(
    "created (oldest first, the default) or -created (newest first).",
  ),
  limit: DataQueryParams.shape.limit.describe(
    `How many documents to return, 1 to ${ARTIFACT_DATA.caps.pageDocuments}.`,
  ),
  after: DataQueryParams.shape.after.describe(
    "The next of the previous page, with the same filters. Omit it for the first page.",
  ),
});
export type QueryDataInput = z.infer<typeof QueryDataInput>;
export const CountDataInput = z.object({
  ...OnArtifact,
  collection: collectionArg,
  by: DataCountParams.shape.by.describe(
    'Optional: count only the documents this author created (a document\'s _by, "owner" for the owner side).',
  ),
  equalsField: equalsFieldArg(DataCountParams.shape.equalsField),
  equalsValue: equalsValueArg,
});
export type CountDataInput = z.infer<typeof CountDataInput>;
export const CreateDataDocumentInput = z.object({
  ...OnCollection,
  body: bodyArg,
  ...Retry,
});
export type CreateDataDocumentInput = z.infer<typeof CreateDataDocumentInput>;
export const ReplaceDataDocumentInput = z.object({
  ...OnCollection,
  id: documentIdArg,
  body: bodyArg,
  ...Retry,
});
export type ReplaceDataDocumentInput = z.infer<typeof ReplaceDataDocumentInput>;
export const DeleteDataDocumentInput = z.object({
  ...OnCollection,
  id: documentIdArg,
  confirm: confirmArg,
  ...Retry,
});
export type DeleteDataDocumentInput = z.infer<typeof DeleteDataDocumentInput>;
export const CreateDataDocumentsInput = z.object({
  ...OnCollection,
  documents: DataBulkCreate.shape.documents.describe(
    `1 to ${ARTIFACT_DATA.caps.bulkDocuments} bodies (JSON objects), added together or not at all.`,
  ),
  ...Retry,
});
export type CreateDataDocumentsInput = z.infer<typeof CreateDataDocumentsInput>;
export const ReplaceDataDocumentsInput = z.object({
  ...OnCollection,
  documents: BulkReplace.shape.documents.describe(
    `1 to ${ARTIFACT_DATA.caps.bulkDocuments} entries of { id, body } with distinct IDs, replaced together or not at all.`,
  ),
  ...Retry,
});
export type ReplaceDataDocumentsInput = z.infer<typeof ReplaceDataDocumentsInput>;
export const DeleteDataDocumentsInput = z.object({
  ...OnCollection,
  ids: DataBulkRemove.shape.ids.describe(
    `1 to ${ARTIFACT_DATA.caps.bulkDocuments} distinct document IDs, deleted together or not at all.`,
  ),
  confirm: confirmArg,
  ...Retry,
});
export type DeleteDataDocumentsInput = z.infer<typeof DeleteDataDocumentsInput>;
export const ExportDataInput = z.object({
  ...OnArtifact,
  after: z
    .string()
    .min(1)
    .max(80)
    .optional()
    .describe("The next of the previous page. Omit it for the first page, which has the header."),
});
export type ExportDataInput = z.infer<typeof ExportDataInput>;

/** `POST /api/v1/artifacts/:id/data/erase`: the owner's erase of all the artifact's data. */
export const DataEraseRequest = z.strictObject({ confirm: z.literal(true) });
export const DataErased = z.object({
  erased: z.literal(true),
  generation: z.number().int().min(0),
});
export type DataErased = z.infer<typeof DataErased>;

/** An author as the owner side names one: the opaque per-artifact visitor ID in `_by`. */
export const DataAuthor = z.string().regex(/^v_[A-Za-z0-9_-]{16,64}$/, "Invalid author");

/**
 * `POST /api/v1/artifacts/:id/data/authors/:author/delete`: deletes the documents one author
 * created, up to `AUTHOR_DELETE_PAGES` bulk deletes a call; `more` asks for another call.
 */
export const DataAuthorDeleteRequest = z.strictObject({ confirm: z.literal(true) });
export const DataAuthorDeleted = z.object({ removed: z.number().int().min(0), more: z.boolean() });
export type DataAuthorDeleted = z.infer<typeof DataAuthorDeleted>;

/** Bulk deletes of one author's documents one call makes at most (100 documents each). */
export const AUTHOR_DELETE_PAGES = 5;

/**
 * The request limit on owner-side reads and export pages (describe, get, query, count, export;
 * decision 0026, "Delivery 8 measurements", "Owner-side reads"), counted in `rate_limits` after
 * authorization and before the object call. Per acting account (a person or a service token)
 * per minute, matching the object's own per-caller read rate, so a full export of any plan (at
 * most 160 pages of 500 rows a day) fits one minute; and per owner per 24 hours, `perDataArtifactPerDay`
 * times the owner plan's data artifacts (Free 1,000, Pro 10,000, Team 50,000), which bounds a
 * saturated Pro owner's month of these reads to about US$0.74 instead of about US$36. Deletes,
 * the owner's erase, a person's rights operations and the page's commands are never counted here.
 */
export const DATA_OWNER_READS = {
  perActorPerMinute: 300,
  perDataArtifactPerDay: 1_000,
  actorWindowMs: 60_000,
  ownerWindowMs: 86_400_000,
} as const;

export const EraseArtifactDataInput = z.object({
  ...OnArtifact,
  confirm: z
    .literal(true)
    .describe("true, sent only after the user explicitly confirmed erasing all of this data."),
  ...Retry,
});
export type EraseArtifactDataInput = z.infer<typeof EraseArtifactDataInput>;
export const DeleteAuthorDataInput = z.object({
  ...OnArtifact,
  author: DataAuthor.describe(
    "The author: the opaque _by of their documents (v_ and 16 to 64 characters), never an email.",
  ),
  confirm: confirmArg,
  ...Retry,
});
export type DeleteAuthorDataInput = z.infer<typeof DeleteAuthorDataInput>;

/** The MCP tools of who may write from the page (delivery 9). */
export const GetDataWritersInput = z.object(OnArtifact);
export type GetDataWritersInput = z.infer<typeof GetDataWritersInput>;
export const SetDataWritersInput = z.object({
  ...OnArtifact,
  writers: DataWriters.describe(
    "signed_in: signed-in visitors who can open the artifact, after they allow the page. anyone: also people without an account, on a public artifact, after a human check; ask the user first.",
  ),
});
export type SetDataWritersInput = z.infer<typeof SetDataWritersInput>;
