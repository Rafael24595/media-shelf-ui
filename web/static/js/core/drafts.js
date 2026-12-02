// What the owner is writing or ticking, kept while a view is drawn again (data reloaded when
// coming back to the tab, polling, another change in the same list). A control registered
// with keep() under a key gets its value back when it is created again with that key; keys
// start with the id of what they belong to ("REQ-…/note", "REV-0003/resolution"), so
// forget(id) drops them once that is done.

const drafts = new Map();

// keep restores a control's value saved under key, if any, and saves it as it changes.
export function keep(control, key) {
  const prop = control.type === 'checkbox' ? 'checked' : 'value';
  if (drafts.has(key)) control[prop] = drafts.get(key);
  control.addEventListener(prop === 'checked' ? 'change' : 'input', () => drafts.set(key, control[prop]));
  return control;
}

// forget drops every draft of id.
export function forget(id) {
  for (const key of [...drafts.keys()]) if (key.startsWith(id + '/')) drafts.delete(key);
}
