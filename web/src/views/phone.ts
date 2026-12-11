// Phone access (ADR-0033): the QR code to open media-shelf on the phone, with the code in it;
// the address and the code to type instead; the certificate's fingerprint; a new code.

import { renewPhoneCode } from '../core/api.js';
import { drawSettings } from '../components/settings.js';
import { $, toast } from '../core/dom.js';
import { state } from '../core/state.js';
import { render } from '../core/template.js';

export function renderPhone(): void {
  const status = state.phone ?? { on: false, addresses: [] };
  const page = render('views/phone').mount($('#view'));
  page.show('on', status.on).show('off', !status.on).show('none', status.on && !status.addresses.length);
  if (!status.on) return;
  let chosen = status.addresses[0] ?? '';
  let renewals = 0; // a new code is a new QR code: its address changes with it
  const draw = () => {
    page.clear('addresses');
    for (const a of status.addresses) {
      page.add('addresses', 'address', (f) => f.text('label', a).toggle('label', 'on', a === chosen)
        .on('label', 'click', () => { chosen = a; draw(); }));
    }
    const qr = page.slot<HTMLImageElement>('qr');
    qr.hidden = !chosen;
    if (chosen) qr.src = `/api/phone/qr?address=${encodeURIComponent(chosen)}&n=${renewals}`;
    page.text('code', state.phone?.code || '').text('fingerprint', state.phone?.fingerprint || '');
  };
  page.on('renew', 'click', async () => {
    if (!confirm('Make a new code? Every phone will have to scan or type it again.')) return;
    try {
      await renewPhoneCode();
      renewals++;
      draw();
      drawSettings();
      toast('New code made: phones signed in before have to give it again');
    } catch (err) {
      toast('The code could not be renewed: ' + (err instanceof Error ? err.message : String(err)), 'err');
    }
  });
  draw();
}
