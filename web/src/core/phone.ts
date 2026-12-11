// What the computer's panel says of the phones signed in (ADR-0034).

import { LOCALE } from './proposals.js';

// seenWhen says when a phone was last seen: "just now", "12 min ago", "today at 18:40",
// "yesterday at 18:40", or the date.
export function seenWhen(seen: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - seen.getTime()) / 60000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const time = seen.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (seen.toDateString() === now.toDateString()) return `today at ${time}`;
  if (seen.toDateString() === yesterday.toDateString()) return `yesterday at ${time}`;
  return seen.toLocaleDateString(LOCALE);
}

// phoneState is the word the settings menu shows for the phone's access.
export function phoneState(status: { on: boolean; paused: boolean } | null): 'on' | 'off' | 'paused' {
  if (!status?.on) return 'off';
  return status.paused ? 'paused' : 'on';
}
