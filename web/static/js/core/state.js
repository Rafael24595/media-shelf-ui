// The single mutable state of the page. Data comes from the API; what is shown comes from
// the URL (see router.js); nothing here is persisted.

export const state = {
  schema: null,
  data: {},      // media -> {version, items}
  queue: null,   // {version, items}
  report: null,  // validation report (status badge, Validación)
  photos: null,  // {configured, list, byName} from /api/photos
  requests: null, // {configured, notifiers, list} from /api/requests, and when they were read (checked)
  thumbs: null,  // id -> version of its cover thumbnail, from /api/thumbs (ADR-0017)
  view: {},      // media -> list state parsed from the URL: {q, consumed, reviewed, lists, sort, dir, page, size}
  selected: {},  // media -> Set of ids (not part of the URL)
  photosLeftOut: new Set(), // pending photos left out of the next catalog request (Fotos)
  lastQuery: {}, // media -> last list query string, so the nav returns to the same view
  renderedKey: null, // parseRoute().key of what #view shows; the drawer is not part of it
  stale: false,      // data changed: the next route() renders again even with the same key
  lastURL: '',       // URL currently shown, to restore it when leaving is cancelled
  lastHistState: null,
  drawerItem: null,  // "media/id" of the item open in the drawer, if any
  current: {},       // media -> id of the item last opened (its row is highlighted)
  drawerGuard: null, // () => true while the drawer has unsaved changes
};
