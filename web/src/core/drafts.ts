// What the owner is writing or ticking, kept while a view is drawn again (data reloaded when
// coming back to the tab, polling, another change in the same list). A control registered
// with keep() under a key gets its value back when it is created again with that key; keys
// start with the id of what they belong to ("REQ-…/note", "REV-0003/resolution"), so
// forget(id) drops them once that is done.

const drafts = new Map<string, string | boolean>();

// keep restores a control's value saved under key, if any, and saves it as it changes.

// Control is what keep() uses of a form control (an input, a textarea, a select).
export interface Control {
  type: string;
  value: string;
  checked?: boolean;
  addEventListener(type: string, listener: () => void): void;
}

export function keep<C extends Control>(control: C, key: string): C {
  const checkbox = control.type === 'checkbox';
  const saved = drafts.get(key);
  if (saved !== undefined) {
    if (checkbox) control.checked = Boolean(saved);
    else control.value = String(saved);
  }
  control.addEventListener(checkbox ? 'change' : 'input', () => drafts.set(key, checkbox ? Boolean(control.checked) : control.value));
  return control;
}

// forget drops every draft of id.
export function forget(id: string): void {
  for (const key of [...drafts.keys()]) if (key.startsWith(id + '/')) drafts.delete(key);
}
