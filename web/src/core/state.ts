// The single mutable state of the page. Data comes from the API; what is shown comes from
// the URL (see router.ts); nothing here is persisted.

import type { CoverList, DeletedImage, Item, Manifest, Photo, PhoneStatus, Report, Request, RequestList, Schema, Trashed } from './api-types.js';
import type { ListView } from './listview.js';

// Requests is GET /api/requests as the page keeps it: list is its requests (empty when they
// could not be read) and checked when they were last read.
export interface Requests extends RequestList {
  list: Request[];
  checked?: Date;
}

// Loaded is a data file as the page keeps it: its rows and the version to send back.
export interface Loaded {
  version: string;
  items: Item[];
}

// Wishlist is GET /api/wishlist as the page keeps it.
export interface Wishlist extends Loaded {
  owned: Record<string, string[]>; // wanted wish id -> ids of the items it matches
}

// Photos is GET /api/photos as the page keeps it, with the photos also by name.
export interface Photos {
  configured: boolean;
  list: Photo[];
  byName: Map<string, Photo>;
}

// The schema is loaded before anything is drawn: read it through schema() (model.ts), which
// says so if it is not. What else is null has not been loaded yet.
export interface State {
  schema: Schema | null;
  manifest: Manifest | null; // the data's manifest (media-shelf ADR-0034); null until loaded
  data: Record<string, Loaded>; // media -> its file, once loaded
  queue: Loaded | null;         // the review queue
  wishlist: Wishlist | null;    // the wishlist (ADR-0022)
  report: Report | null;        // validation report (status badge, Validation)
  photos: Photos | null;
  trash: Trashed[];             // the photos deleted, in .trash/ (ADR-0037); read by Photos
  deletedImages: DeletedImage[]; // the images removed from the items (ADR-0041); read by Photos
  requests: Requests | null;
  phone: PhoneStatus | null; // GET /api/phone: the phone's access, for the panel (ADR-0033)
  thumbs: Record<string, string> | null; // id -> version of its cover thumbnail, from /api/thumbs (ADR-0017)
  covers: CoverList | null;     // every cover with its size, from /api/covers (ADR-0039)
  view: Record<string, ListView>; // media -> list state parsed from the URL
  selected: Record<string, Set<string>>; // media -> ids selected (not part of the URL)
  photosLeftOut: Set<string>;   // pending photos left out of the next catalog request (Photos)
  lastQuery: Record<string, string>; // media -> last list query string, so the nav returns to the same view
  renderedKey: string | null;   // parseRoute().key of what #view shows; the drawer is not part of it
  stale: boolean;               // data changed: the next route() renders again even with the same key
  lastURL: string;              // URL currently shown, to restore it when leaving is cancelled
  lastHistState: unknown;
  drawerItem: string | null;    // "media/id" of the item open in the drawer, if any
  current: Record<string, string>; // media -> id of the item last opened (its row is highlighted)
  drawerGuard: (() => boolean) | null; // true while the drawer has unsaved changes
}

export const state: State = {
  schema: null,
  manifest: null,
  data: {},
  queue: null,
  wishlist: null,
  report: null,
  photos: null,
  trash: [],
  deletedImages: [],
  requests: null,
  phone: null,
  thumbs: null,
  covers: null,
  view: {},
  selected: {},
  photosLeftOut: new Set(),
  lastQuery: {},
  renderedKey: null,
  stale: false,
  lastURL: '',
  lastHistState: null,
  drawerItem: null,
  current: {},
  drawerGuard: null,
};
