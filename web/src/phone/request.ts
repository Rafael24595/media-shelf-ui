// A request and its proposal, read only (ADR-0035): what was asked, the entries and photos it
// names, each proposed operation as the computer describes it, and, once decided, the outcome.
// The proposal is decided on the computer, where it is checked against the data.

import type { Request } from '../core/api-types.js';
import { plural } from '../core/labels.js';
import { describeOperation, refNames, resultText, resultTone, statusTone } from '../core/proposals.js';
import { photoExists, photoThumbURL, photoURL } from '../core/photos.js';
import { state } from '../core/state.js';
import { type Fragment, render } from '../core/template.js';
import { requestHead, requestStatus } from './review-show.js';

// renderRequest draws a request; it answers its id for the title, or null when there is none.
export function renderRequest(view: HTMLElement, id: string): string | null {
  const r = (state.requests?.list || []).find((x) => x.id === id);
  if (!r) return null;
  const page = render('phone/request').mount(view);
  page.text('status', requestStatus(r)).toggle('status', (r.problem ? 'err' : statusTone(r.status)) || 'plain', true)
    .text('sub', requestHead(r)).text('problem', r.problem || '').show('problem', Boolean(r.problem))
    .text('note', r.note || '').show('note-part', Boolean(r.note))
    .text('failure', r.failure || '').show('failure-part', Boolean(r.failure))
    .text('comment', r.review?.note || '').show('review-part', Boolean(r.review?.note))
    .show('decide', r.status === 'proposed' && !r.problem);
  const entryList = r.kind === 'wish' ? 'wish' : 'review'; // a wish request names wishes
  for (const e of r.entries || []) page.add('entries', 'entry', (f) => f.text('link', e).href('link', `/${entryList}/${encodeURIComponent(e)}`));
  page.show('entries-part', Boolean(r.entries?.length));
  for (const name of (r.photos || []).filter(photoExists)) {
    page.add('images', 'image', (f) => f.href('link', photoURL(name)).attr('img', 'src', photoThumbURL(name)));
  }
  drawProposal(page, r);
  return r.id;
}

function drawProposal(page: Fragment, r: Request): void {
  const ops = r.proposal?.operations || [];
  if (!r.proposal || r.problem) {
    page.show('proposal-part', false);
    return;
  }
  page.text('proposal-title', `Proposal · ${plural(ops.length, 'operation', 'operations')}${r.proposal.by ? ` · by ${r.proposal.by}` : ''}`)
    .text('summary', r.proposal.summary || '').show('summary', Boolean(r.proposal.summary));
  const results = new Map((r.review?.results || []).map((x) => [x.index, x]));
  const refs = refNames(ops, r.review?.results);
  ops.forEach((op, i) => page.add('ops', 'op', (f) => {
    const d = describeOperation(op, refs);
    const res = results.get(i);
    f.text('verb', d.verb).text('title', d.title).text('detail', d.detail)
      .text('description', d.description ?? '').show('description', Boolean(d.description))
      .text('question', d.question).show('question', Boolean(d.question))
      .text('why', d.why).show('why', Boolean(d.why))
      .text('result', res ? resultText(res) : '').show('result', Boolean(res && resultText(res)));
    if (res) f.toggle('result', resultTone(res.status) || 'plain', true).attr('result', 'title', res.message || '');
    for (const c of d.changes || []) f.add('changes', 'change', (row) => row.text('field', c.field).text('from', c.from || '—').text('to', c.to || '—'));
    for (const field of d.fields || []) f.add('fields', 'field', (row) => row.text('name', field.name).text('value', field.value));
    for (const ev of d.evidence) {
      f.add('evidence', 'source', (row) => {
        if (ev.url) row.text('link', ev.text).href('link', ev.url).show('text', false);
        else row.text('text', ev.text).show('link', false);
      });
    }
    f.show('changes', Boolean(d.changes?.length)).show('fields', Boolean(d.fields?.length)).show('evidence', d.evidence.length > 0);
  }));
}
