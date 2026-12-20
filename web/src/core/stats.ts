// The figures of the Storage page (ADR-0045): what the data takes on disk, from
// GET /api/stats. No DOM: views/storage.ts draws them.

import type { StatsResponse, Usage } from './api-types.js';
import { formatBytes } from './trash.js';

// StatRow is a line of a card: what it counts, its figure, and where it leads (optional).
export interface StatRow { label: string; value: string; href?: string; drawer?: boolean; note?: string }

// StatCard is a card of the Storage section: its title, its main figure with what it is, and
// its lines.
export interface StatCard { title: string; href?: string; big: string; sub: string; rows: StatRow[] }

const plural = (n: number, one: string, many = one + 's'): string => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;
const usage = (u: Usage, noun: string): string => `${formatBytes(u.bytes)} · ${plural(u.files, noun)}`;
const sum = (us: Usage[]): Usage => us.reduce((a, u) => ({ files: a.files + u.files, bytes: a.bytes + u.bytes }), { files: 0, bytes: 0 });

// MediaRef is what the cards need of a media type: its key, label, id prefix and the links
// to its list and to an item.
export interface MediaRef { media: string; label: string; prefix: string; list: string; item: (id: string) => string }

// storageCards turns the figures into cards: the data files, the item images and the photos
// (each with its thumbnails: made again by themselves, so not space to free), and the space
// that can be freed (the trash).
export function storageCards(s: StatsResponse, media: MediaRef[]): StatCard[] {
  const cards: StatCard[] = [];
  const data = sum(s.data.map((f) => ({ files: 1, bytes: f.bytes })));
  cards.push({
    title: 'Data files', big: formatBytes(data.bytes), sub: plural(s.data.length, 'file'),
    rows: s.data.map((f) => ({ label: f.name, value: f.name.toLowerCase().endsWith('.csv') ? `${plural(f.rows, 'row')} · ${formatBytes(f.bytes)}` : formatBytes(f.bytes) })),
  });
  if (s.images) {
    const g = s.images.gallery;
    const total = sum(Object.values(g.by_prefix));
    const items = Object.values(g.items).reduce((a, n) => a + n, 0);
    const known = new Set(media.map((m) => m.prefix));
    // the lines add up to the total: each media type's own space (an image that is the same
    // file as a photo takes none: it is told apart, and counted under Photos) and the thumbnails
    const own = (prefix: string): number => (g.by_prefix[prefix]?.bytes ?? 0) - (g.shared_by_prefix?.[prefix]?.bytes ?? 0);
    const line = (label: string, prefix: string, href?: string): StatRow => {
      const shared = g.shared_by_prefix?.[prefix];
      return {
        label, href, value: `${formatBytes(own(prefix))} · ${plural(g.items[prefix] ?? 0, 'item')}`,
        note: shared?.files ? `Besides, ${plural(shared.files, 'image')} (${formatBytes(shared.bytes)}) that are the same files as photos: counted under Photos` : undefined,
      };
    };
    const rows: StatRow[] = media.filter((m) => g.by_prefix[m.prefix]).map((m) => line(m.label, m.prefix, m.list));
    for (const prefix of Object.keys(g.by_prefix)) {
      if (!known.has(prefix)) rows.push(line(`Other (${prefix})`, prefix));
    }
    rows.push({ label: 'Thumbnails', value: usage(s.images.thumbs, 'file'), note: 'Made again by themselves when missing' });
    if (g.shared.files) rows.push({ label: 'Shared with photos, not counted', value: usage(g.shared, 'image'), note: 'The same files as photos (linked, not copied): they take no space of their own, and are counted under Photos' });
    cards.push({ title: 'Item images', big: formatBytes(total.bytes - g.shared.bytes + s.images.thumbs.bytes), sub: `${plural(total.files, 'image')} of ${plural(items, 'item')}, with their thumbnails`, rows });
    if (g.largest.length) {
      const byPrefix = new Map(media.map((m) => [m.prefix, m]));
      cards.push({
        title: 'Largest images', big: formatBytes(g.largest[0]!.bytes), sub: 'the largest image',
        rows: g.largest.map((im) => {
          const m = byPrefix.get(im.id.split('-')[0] ?? '');
          return { label: `${im.id} · ${im.name}`, value: formatBytes(im.bytes), href: m?.item(im.id), drawer: Boolean(m) };
        }),
      });
    }
  }
  if (s.photos) {
    const total = sum(s.photos.folders);
    cards.push({
      title: 'Photos', href: '/photos', big: formatBytes(total.bytes), sub: plural(total.files, 'file'),
      rows: [...s.photos.folders.map((f) => ({ label: f.name || '(top folder)', value: usage(f, 'file') })),
        { label: 'Thumbnails', value: usage(s.photos.thumbs, 'file'), note: 'Made again by themselves when missing' }],
    });
  }
  const freeable: StatRow[] = [];
  // each leads to its trash on Photos, open, when there is something in it
  if (s.photos) freeable.push({ label: 'Photo trash', href: s.photos.trash.files ? '/photos#trash' : undefined, value: usage(s.photos.trash, 'file') });
  if (s.images) freeable.push({ label: 'Image trash', href: s.images.trash.files ? '/photos#image-trash' : undefined, value: usage(s.images.trash, 'file') });
  if (freeable.length) {
    const all = sum([s.photos?.trash, s.images?.trash].filter((u): u is Usage => Boolean(u)));
    cards.push({ title: 'Can be freed', big: formatBytes(all.bytes), sub: 'emptying the trash, on Photos', rows: freeable });
  }
  return cards;
}

// computedText says when and how quickly the figures were worked out.
export const computedText = (s: StatsResponse): string =>
  `Worked out at ${new Date(s.computed).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} in ${s.elapsed_ms.toLocaleString('en')} ms`;
