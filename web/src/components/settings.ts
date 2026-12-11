// The settings in the top bar (⚙): what is set once rather than used every day, kept out of
// the bar: the phone's access (ADR-0033) and the theme (ADR-0024).

import { $ } from '../core/dom.js';
import { phoneState } from '../core/phone.js';
import { state } from '../core/state.js';
import { popover } from './popover.js';

export function startSettings(): void {
  popover($('#settings-btn'), $('#settings-menu'));
  drawSettings();
}

// drawSettings says whether the phone's access is on, off or paused, after GET /api/phone.
export function drawSettings(): void {
  const word = phoneState(state.phone);
  const mark = $('#settings-phone-state');
  mark.textContent = word;
  mark.classList.toggle('paused', word === 'paused');
}
