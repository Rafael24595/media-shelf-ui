// Shapes of what the server sends, written to match the Go types they come from
// (internal/api/types.go and the packages it uses): keep both in step. The compiler checks how
// the frontend uses them, not what the server really sends. Times are RFC 3339 text.

// --- the schema (GET /api/schema: media-shelf's schema.json as it is; internal/schema) ---

// Column is one column of a CSV file (schema.Column).
export interface Column {
  name: string;
  type: string; // id, text, list, enum, boolean, integer, date, isbn
  required?: boolean;
  description?: string;
  values?: string;    // key of the vocabulary its values come from
  min?: number;       // integer, or each integer of a list
  max?: number;
  item_type?: string; // for lists of integers
  style?: string;     // "kebab": lowercase, hyphens instead of spaces
  synonyms?: string;  // key of the vocabulary of synonyms
  forbidden?: string; // key of the vocabulary of forbidden values
  allow_year_only?: boolean;
  references?: string; // "data_ids"
  scale?: string;
  format?: string;     // "url": list items are absolute http(s) URLs
}

// MediaType is one kind of item and its file (schema.MediaType).
// Manifest is what the data folder's manifest says (GET /api/manifest): its schema version,
// and what a migration made up (media-shelf ADR-0034).
export interface Manifest {
  schema_version: string;
  migrated?: { consumed_on?: { value: string; on: string } };
}

export interface MediaType {
  label: string;
  file: string;
  id_prefix: string;
  formats: string[];
  copies_by?: string; // the column naming its copies: formats, or platform (media-shelf ADR-0024)
  color?: string;      // its colour, a name of the colors vocabulary (media-shelf ADR-0033)
  extra_columns: Column[];
}

// Vocabulary is one of the schema's vocabularies: a list of values, a map of synonyms or
// labels (value -> text), or which media types a value applies to (value -> media types).
export type Vocabulary = string[] | Record<string, string> | Record<string, string[]>;

// ReviewQueueSchema describes the review queue file (schema.ReviewQueue).
export interface ReviewQueueSchema {
  file: string;
  id_prefix: string;
  columns: Column[];
  statuses: string[];
  reasons: Record<string, string>; // reason -> description
}

export interface Schema {
  version: string;
  core_columns: Column[];
  media_types: Record<string, MediaType>;
  vocabularies: Record<string, Vocabulary>;
  identifying_fields: string[];
  review_queue: ReviewQueueSchema;
  wishlist: WishlistSchema;
  manifest?: { file: string; required: boolean };
}

// WishlistSchema describes the wishlist file (schema.Wishlist; media-shelf ADR-0019).
export interface WishlistSchema {
  file: string;
  id_prefix: string;
  columns: Column[];
  statuses: string[];
  priorities: string[];
}

// --- the data ---

// Fields are column -> value, all text: what a form edits and a write sends.
export type Fields = Record<string, string>;

// Item is a CSV row as the server sends it (store.Item): it always has its id.
export type Item = Fields & { id: string };

// Collection is a data file (GET /api/items/{media}, GET /api/queue; store.Collection).
export interface Collection {
  file: string;
  version: string; // to send back in If-Match
  items: Item[];
}

// ItemResponse answers a write of a row (itemResponse, queueItemResponse).
export interface ItemResponse {
  item: Item;
  version: string;
  moved?: string[]; // photos moved to review/processed/, for a queue entry
  unbound?: Record<string, string>; // photos no longer named after the entry: old -> new (ADR-0029)
}

// WishlistResponse is GET /api/wishlist (wishlistResponse): the wishes and, for each wanted
// one already owned, the ids of the items with its media type and title.
export interface WishlistResponse extends Collection {
  owned: Record<string, string[]>;
}

// AcquireResponse answers POST /api/wishlist/{id}/acquire: the item created and the wish
// closed, with the new version of each file.
export interface AcquireResponse {
  item: Item;
  item_version: string;
  wish: Item;
  wish_version: string;
}

export interface ReviewedResponse {
  changed: number;
  version: string;
}

// --- validation (GET /api/validate; internal/validate) ---

export interface Issue {
  severity: string;
  file: string;
  line: number;
  id?: string;
  field?: string;
  message: string;
}

export interface FileSummary {
  file: string;
  rows: number;
  open?: number;    // review queue only
  is_queue?: boolean;
  reviewed?: number;
  wanted?: number;  // wishlist only
  is_wishlist?: boolean;
}

export interface Report {
  schema_version: string;
  data_schema_version?: string; // from the data's manifest
  files: FileSummary[];
  errors: Issue[];
  warnings: Issue[];
  rows: number;
  reviewed: number;
}

// ErrorResponse is the body of a failed request (errorResponse).
export interface ErrorResponse {
  error: string;    // incompatible, validation, conflict, not found, or the message itself
  message?: string;
  issues?: Issue[];
}

// --- the server (GET /api/info; api.Info) ---

export interface Info {
  version: string;
  data_dir: string;
  schema_file: string;
  photos_dir: string;
  images_dir: string;
  notifiers: string[];
  config_file: string;
}

// --- photos to catalog (GET /api/photos; internal/photos) ---

export interface Photo {
  name: string;
  folder: string; // relative to photos_dir, with "/"; "" for the folder itself
  size: number;
  modified: string;
  thumbnail?: boolean; // a thumbnail can be made of it; not of WebP, shown as it is (ADR-0030)
}

export interface PhotoList {
  configured: boolean;
  photos: Photo[];
}

export interface SkippedFile {
  name: string;
  reason: string;
}

export interface UploadResponse {
  photos: Photo[];
  skipped: SkippedFile[];
  reused?: string[]; // photos already there with the same bytes, returned instead of a copy (ADR-0029)
}

// --- item images and covers (internal/images, internal/covers) ---

export interface Image {
  name: string;
  cover: boolean;
  size: number;
  modified: string;
  thumbnail: boolean; // a thumbnail can be made of it; not of WebP, shown as it is (ADR-0030)
}

// CoverSearch is the configured web search for a cover (covers.search, ADR-0046).
export interface CoverSearch {
  name: string;
  url: string;              // {query} where the search goes
  open?: 'tab' | 'window';  // tab by default
  width?: number | string;  // the window's: pixels (800) or a share of the screen ("40%"); absent: the default
  height?: number | string;
}

export interface ImageList {
  configured: boolean;
  images: Image[];      // cover first, then the rest by name
  cover_lookup: boolean; // a cover lookup is configured for the media type
  cover_search?: CoverSearch; // a web search for the cover, by hand (ADR-0046); absent: no link
  deleted?: string;     // after a removal: where it went in the image trash, to undo it (ADR-0066)
}

export interface ImageUploadResponse {
  images: Image[];
  skipped: SkippedFile[];
}

export interface CoverCandidate {
  url: string;
  thumb?: string;
  source: string;
  title: string;
  page?: string;
  language?: string;
  width?: number;
  height?: number;
}

export interface CoverGroup {
  source: string;
  notice?: string; // attribution the source asks to show with its images
  candidates: CoverCandidate[];
  error?: string;  // why the source could not be asked
}

export interface CoverCandidates {
  groups: CoverGroup[];
}

// CoverList is GET /api/covers (ADR-0039): every cover with its size as shown (0×0 when it
// could not be read), and the longer side under which a cover is low resolution.
export interface Cover {
  name: string;
  width: number;
  height: number;
}
export interface CoverList {
  low_below: number;
  covers: Record<string, Cover>;
}

// ThumbList is GET /api/thumbs: row id -> version of its cover thumbnail.
export interface ThumbList {
  thumbs: Record<string, string>;
}

// --- syncing the data (GET /api/sync; internal/remote) ---

export interface SyncStatus {
  configured: boolean;
  ready: boolean;
  changes: number;   // local changes not published
  incoming: number;  // remote changes not downloaded, at checked_at
  checked_at: string | null;
  busy: boolean;
  error?: string;
}

export interface SyncError {
  error: string;
  message: string;
  undone: boolean; // the recover action ran: the folder is as it was
}

// --- review requests ---

// RequestStatus is where a review request is in its life (docs/review-requests.md in
// media-shelf).
export type RequestStatus = 'pending' | 'in_progress' | 'proposed' | 'applied' | 'rejected' | 'failed';

export type RequestKind = 'catalog' | 'review' | 'wish' | 'other';

// Change is one field an operation changes (requests.Change).
export interface Change {
  from: string;
  to: string;
}

// Operation is one proposed change to the data (requests.Operation).
export interface Operation {
  op: string; // add_row, update_row, add_entry, update_entry, add_wish or update_wish; any other is shown as unknown
  media?: string;
  id?: string;
  ref?: string;
  fields?: Record<string, string>;
  changes?: Record<string, Change>;
  why?: string;
  evidence?: string[];
  photos?: string[];
}

// Proposal is a reviewer's answer (requests.Proposal).
export interface Proposal {
  by?: string;
  at?: string;
  summary?: string;
  operations: Operation[];
}

// Result is the outcome of one operation once the owner decided (requests.Result).
export interface Result {
  index: number;
  status: string; // applied, conflict, invalid, skipped or not_selected; any other is shown as it is
  id?: string;
  message?: string;
}

// Review is the owner's decision on a proposal (requests.Review).
export interface Review {
  at: string;
  note?: string;
  results?: Result[];
}

// Notification is one attempt of a notifier to pass the request on (requests.Notification).
export interface Notification {
  notifier: string;
  at: string;
  ok: boolean;
  message?: string;
}

// Request is a review request file (requests.Request). Times are RFC 3339 text.
export interface Request {
  contract: string;
  id: string;
  kind: RequestKind;
  status: RequestStatus;
  created: string;
  created_by?: string;
  schema_version?: string;
  photos: string[];
  entries: string[];
  note?: string;
  claimed_by?: string;
  claimed_at?: string;
  heartbeat_at?: string; // refreshed by a reviewer that beats (media-shelf ADR-0016)
  proposal?: Proposal;
  failure?: string;
  notifications?: Notification[];
  review?: Review;
  superseded_by?: string;
  problem?: string; // the file could not be read or does not follow the contract
  problem_line?: number; // where reading it failed, when known (ADR-0042)
}

// Check is whether one operation of a proposal can still be applied (requests.Check).
export interface Check {
  index: number;
  status: string; // ok, duplicate (one row per title, ADR-0038), conflict, invalid
  message?: string;
}

// RequestCheck is GET /api/requests/{id} (requestCheckResponse).
export interface RequestCheck {
  request: Request;
  checks: Check[];
}

// AppliedResponse answers applying a proposal (appliedResponse).
export interface AppliedResponse {
  request: Request;
  moved: string[];
}

// RequestList is GET /api/requests (requestListResponse).
export interface RequestList {
  configured: boolean;
  notifiers: string[];
  review_limit_seconds?: number;
  heartbeat_grace_seconds: number;
  requests: Request[];
}

// PhoneStatus is GET /api/phone (api.phoneResponse; ADR-0033): the phone's access as the
// computer's panel shows it.
export interface PhoneStatus {
  on: boolean;
  addresses: string[];
  code?: string;        // in groups: K7M2-P9XQ-4DTR
  fingerprint?: string; // the certificate's SHA-256, AB:CD:…
  authority?: string; // the local authority's SHA-256 (ADR-0057)
  paused: boolean;      // ADR-0034
  devices: PhoneDevice[]; // the last seen first
}

// PhotoUse is an entry or a request that uses a photo (ADR-0037).
export interface PhotoUse {
  id: string;
  status: string;
  blocks?: boolean; // a request that still needs it: the photo cannot be deleted
}

// PhotoUses is what uses a photo, before deleting it.
export interface PhotoUses {
  entries: PhotoUse[];
  requests: PhotoUse[];
  blocked: boolean;
  namesake?: boolean; // another photo has its name: deleting this one leaves the entries as they are (ADR-0080)
  queue_version: string;
}

// Trashed is a photo in the trash (.trash/).
export interface Trashed {
  path: string;   // in the trash: the key of the other calls
  name: string;   // the name it had, and gets back
  folder: string; // where it was, and goes back to
  size: number;
  modified: string;
  thumbnail: boolean;
}

// DeletedImage is an image removed from an item, in images_dir/.deleted/<id>/ (ADR-0041).
export interface DeletedImage {
  path: string; // "<id>/<name>": the key of the other calls
  id: string;   // the item it was removed from, and goes back to
  name: string;
  size: number;
  modified: string;
  thumbnail: boolean;
}

// TrashResult answers moving a photo to the trash.
export interface TrashResult {
  trashed: Trashed;
  entries: string[]; // entries that no longer list it
  queue_version?: string;
}

// PhoneDevice is a phone signed in (ADR-0034).
export interface PhoneDevice {
  id: string;        // DEV-0001
  name: string;      // what its browser says, until renamed
  signed_in: string; // RFC 3339
  last_seen: string;
  address: string;
}

// Usage is a number of files and the bytes they take (stats.Usage).
export interface Usage { files: number; bytes: number }

// StatsResponse answers GET /api/stats: what the data takes on disk (ADR-0045).
export interface StatsResponse {
  computed: string;
  elapsed_ms: number;
  data: { name: string; bytes: number; rows: number; modified: string }[];
  images?: {
    gallery: { by_prefix: Record<string, Usage>; items: Record<string, number>; shared: Usage; shared_by_prefix?: Record<string, Usage>; largest: { id: string; name: string; bytes: number }[] };
    thumbs: Usage;
    trash: Usage;
  };
  photos?: { folders: ({ name: string } & Usage)[]; thumbs: Usage; trash: Usage };
}
