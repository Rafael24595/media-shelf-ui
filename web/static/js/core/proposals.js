// Review requests and their proposals (ADR-0008) without the DOM: which requests are still
// active, how a request and an operation are described, and which operations can be applied
// together. views/proposals.js draws them.

import { label, MEDIA_SINGULAR, OP_STATUS, REASON_LABELS, REQ_KIND } from './labels.js';
import { findItem } from './model.js';

// splitRequests separates the requests that still need something (proposed, waiting, broken,
// or failed and not retried yet) from the history.
export function splitRequests(requests) {
  const isOpen = (r) => ['proposed', 'pending', 'in_progress'].includes(r.status) || r.problem || (r.status === 'failed' && !r.superseded_by);
  return { open: requests.filter(isOpen), closed: requests.filter((r) => !isOpen(r)) };
}

// waitingForReviewer tells whether some request is still with its reviewer (pending or in
// progress), so its proposal may arrive at any moment.
export const waitingForReviewer = (requests) => requests.some((r) => ['pending', 'in_progress'].includes(r.status) && !r.problem);

export const closedStatus = (r) => ['applied', 'rejected', 'failed'].includes(r.status) || !!r.problem;

// statusTone is the chip colour of a request status.
export function statusTone(status) {
  if (status === 'proposed') return 'warn';
  if (status === 'applied') return 'ok';
  if (status === 'failed' || status === 'rejected') return 'err';
  return '';
}

// resultTone and resultText describe the outcome of an operation of a closed proposal.
export const resultTone = (status) => (status === 'applied' ? 'ok' : status === 'not_selected' ? '' : 'err');

export const resultText = (res) => `${OP_STATUS[res.status] || res.status}${res.id && res.status === 'applied' ? ' · ' + res.id : ''}`;

// requestSummary says what a new request asks for.
export function requestSummary(kind, photos, entries) {
  return `${REQ_KIND[kind]}${photos.length ? ` · ${photos.length} foto(s)` : ''}${entries.length ? ` · ${entries.join(', ')}` : ''}`;
}

// canSendRequest tells whether a request has something to look at: photos or review entries.
export const canSendRequest = (photos, entries) => photos.length > 0 || entries.length > 0;

// toggled adds name to the chosen photos, or takes it out, keeping the order they were
// offered in.
export function toggled(offered, chosen, name) {
  const next = new Set(chosen);
  if (next.has(name)) next.delete(name); else next.add(name);
  return offered.filter((n) => next.has(n));
}

const ENTRY_FIELDS = {
  status: 'Estado', resolution: 'Resolución', related_ids: 'Ids relacionados', photo: 'Fotos', question: 'Pregunta',
  description: 'Descripción', notes: 'Notas', reason: 'Motivo', candidates: 'Candidatos', location: 'Ubicación', media_type: 'Tipo',
};
const entryLabel = (f) => ENTRY_FIELDS[f] || f;

// describeOperation is what the owner reads about one proposed operation: a line saying what
// it does (verb in bold, then title and detail), the description and question of a new entry,
// the changed fields, every field of a new row or entry, and why.
//   changes: [{ field, from, to }] or null; fields: [{ name, value }] (non-empty) or null
export function describeOperation(op) {
  const media = MEDIA_SINGULAR[op.media] || op.media;
  const rowLabel = (k) => label(op.media, k);
  const changes = (labelFor) => Object.entries(op.changes || {}).map(([f, c]) => ({ field: labelFor(f), from: c.from || '', to: c.to || '' }));
  const fields = (f, labelFor) => Object.entries(f).filter(([, v]) => v).map(([k, v]) => ({ name: labelFor(k), value: v }));
  const d = {
    verb: '', title: '', detail: '', description: null, question: '', changes: null, fields: null,
    why: op.why || '',
    evidence: (op.evidence || []).map((text) => ({ text, url: /^https?:\/\//.test(text) ? text : '' })),
  };
  switch (op.op) {
    case 'add_row': {
      const f = op.fields || {};
      const detail = [f.original_title && f.original_title !== f.edition_title ? f.original_title : '', f.formats || f.platform || ''];
      return {
        ...d, verb: `Añadir ${media.toLowerCase()}: `, title: f.edition_title || '(sin título)',
        detail: detail.filter(Boolean).map((x) => ` · ${x}`).join(''), fields: fields(f, rowLabel),
      };
    }
    case 'update_row': {
      const it = findItem(op.id)?.item;
      return { ...d, verb: `Cambiar ${op.id}`, title: it ? ` · ${it.edition_title}` : '', changes: changes(rowLabel) };
    }
    case 'add_entry': {
      const f = op.fields || {};
      return {
        ...d, verb: 'Nueva entrada de revisión: ', title: REASON_LABELS[f.reason] || f.reason || '',
        description: f.description || '', question: f.question || '', fields: fields(f, entryLabel),
      };
    }
    case 'update_entry': {
      const to = op.changes?.status?.to;
      const verb = to === 'resolved' ? 'Resolver' : to === 'discarded' ? 'Descartar' : 'Cambiar';
      return { ...d, verb: `${verb} ${op.id}`, changes: changes(entryLabel) };
    }
    default:
      return { ...d, title: `Operación desconocida: ${op.op}`, why: '', evidence: [] };
  }
}

// dependencies lists, for each operation, the operations whose ${ref} it uses.
export function dependencies(ops) {
  const refOf = new Map(ops.map((op, i) => [op.ref, i]).filter(([r]) => r));
  return ops.map((op) => [...JSON.stringify([op.id, op.fields, op.changes]).matchAll(/\$\{([A-Za-z0-9_-]+)\}/g)]
    .map((m) => refOf.get(m[1])).filter((i) => i !== undefined));
}

// resolveSelection settles which operations can be applied: one that uses another's ${ref} is
// disabled (and unticked) while that one is not ticked, and ticked again when it is, if it
// was ticked before. Operations whose check failed (usable[i] false) stay as they are.
// checked is changed in place; autoOff remembers the operations unticked here, between calls.
// Returns, for each operation, the operation that blocks it, or undefined.
export function resolveSelection(usable, deps, checked, autoOff) {
  const blockedBy = deps.map(() => undefined);
  // a chain of references settles in at most one pass per operation
  for (let pass = 0; pass < deps.length; pass++) {
    deps.forEach((ds, i) => {
      if (!usable[i]) return;
      const blocked = ds.find((d) => !checked[d]);
      blockedBy[i] = blocked;
      if (blocked !== undefined) {
        if (checked[i]) autoOff.add(i);
        checked[i] = false;
      } else if (autoOff.delete(i)) {
        checked[i] = true;
      }
    });
  }
  return blockedBy;
}
