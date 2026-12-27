// Phone access (ADR-0033, ADR-0034): the QR code to open media-shelf on the phone, with the
// code in it; the address and the code to type instead; the certificate's fingerprint; a new
// code; the pause; and the phones signed in, to rename or sign out.

import type { PhoneDevice, PhoneStatus } from '../core/api-types.js';
import { loadPhone, pausePhone, renamePhone, renewPhoneCode, signOutPhone } from '../core/api.js';
import { drawSettings } from '../components/settings.js';
import { $, toast } from '../core/dom.js';
import { seenWhen } from '../core/phone.js';
import { LOCALE } from '../core/proposals.js';
import { state } from '../core/state.js';
import { Fragment, render } from '../core/template.js';

// REFRESH_MS is how often the open panel asks again for the phones signed in.
const REFRESH_MS = 10000;

const OFF: PhoneStatus = { on: false, addresses: [], paused: false, devices: [] };

export function renderPhone(): void {
  const page = render('views/phone').mount($('#view'));
  const status = state.phone ?? OFF;
  page.show('on', status.on).show('off', !status.on).show('none', status.on && !status.addresses.length);
  if (!status.on) return;
  const panel = page.slot('on');
  let chosen = status.addresses[0] ?? '';
  let renewals = 0; // a new code is a new QR code: its address changes with it
  let editing = ''; // the id of the phone being renamed

  const draw = () => {
    const now = state.phone ?? OFF;
    page.clear('addresses');
    for (const a of now.addresses) {
      page.add('addresses', 'address', (f) => f.text('label', a).toggle('label', 'on', a === chosen)
        .on('label', 'click', () => { chosen = a; draw(); }));
    }
    const qr = page.slot<HTMLImageElement>('qr');
    qr.hidden = !chosen;
    const src = `/api/phone/qr?address=${encodeURIComponent(chosen)}&n=${renewals}`;
    if (chosen && qr.getAttribute('src') !== src) qr.src = src; // the same code: no new request
    page.text('code', now.code || '').text('fingerprint', now.fingerprint || '').text('authority', now.authority || '')
      .prop('paused-note', 'hidden', !now.paused).prop('pause', 'hidden', now.paused)
      .prop('no-devices', 'hidden', now.devices.length > 0).prop('devices-part', 'hidden', now.devices.length === 0);
    page.clear('devices');
    for (const d of now.devices) page.add('devices', 'device', (f) => drawDevice(f, d));
    drawSettings();
  };

  const drawDevice = (f: Fragment, d: PhoneDevice) => {
    const signedIn = new Date(d.signed_in);
    f.text('name', d.name).text('id', d.id).text('address', d.address)
      .text('seen', seenWhen(new Date(d.last_seen), new Date()))
      .attr('seen', 'title', new Date(d.last_seen).toLocaleString(LOCALE))
      .text('signed', signedIn.toLocaleDateString(LOCALE)).attr('signed', 'title', signedIn.toLocaleString(LOCALE));
    const input = f.slot<HTMLInputElement>('name-input');
    const renaming = editing === d.id;
    f.prop('name', 'hidden', renaming).prop('name-input', 'hidden', !renaming).text('rename', renaming ? 'Save' : 'Rename');
    let done = false; // Enter, Escape and the blur that follows them end the same edit once
    const finish = async (save: boolean) => {
      if (done) return;
      done = true;
      editing = '';
      const name = input.value.trim();
      if (save && name && name !== d.name) await act(() => renamePhone(d.id, name), 'The phone could not be renamed');
      else draw();
    };
    if (renaming) {
      input.value = d.name;
      queueMicrotask(() => { input.focus(); input.select(); });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); void finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); void finish(false); }
      });
      input.addEventListener('blur', () => { void finish(true); });
    }
    f.on('rename', 'mousedown', (e) => { if (renaming) e.preventDefault(); }) // keep the input's focus: Save saves once
      .on('rename', 'click', () => {
        if (renaming) { void finish(true); return; }
        editing = d.id;
        draw();
      })
      .on('sign-out', 'click', () => {
        if (!confirm(`Sign out "${d.name}"? It will have to give the code again.`)) return;
        void act(() => signOutPhone(d.id), 'The phone could not be signed out', `"${d.name}" signed out`);
      });
  };

  // act runs a change of the panel, then draws its answer; on failure it says so.
  const act = async (change: () => Promise<unknown>, failed: string, done?: string) => {
    try {
      await change();
      if (done) toast(done);
    } catch (err) {
      toast(`${failed}: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
    draw();
  };

  page.on('renew', 'click', () => {
    if (!confirm('Make a new code? The current one will let no new phone in; the phones signed in stay in.')) return;
    void act(async () => { await renewPhoneCode(); renewals++; }, 'The code could not be renewed', 'New code made');
  });
  page.on('pause', 'click', () => { void act(() => pausePhone(true), 'The access could not be paused', 'Phone access paused'); });
  page.on('resume', 'click', () => { void act(() => pausePhone(false), 'The access could not be resumed', 'Phone access resumed'); });
  page.on('sign-out-all', 'click', () => {
    if (!confirm('Sign out every phone? Each will have to give the code again.')) return;
    void act(() => signOutPhone(), 'The phones could not be signed out', 'Every phone signed out');
  });
  draw();
  // the list as it is now, and again while the panel is open: phones sign in from elsewhere
  const refresh = async () => {
    if (!panel.isConnected) { clearInterval(timer); return; }
    if (document.hidden || editing) return;
    await loadPhone();
    if (panel.isConnected && !editing) draw();
  };
  const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
  void refresh();
}
