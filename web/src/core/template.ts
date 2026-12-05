// HTML templates of the views and components (ADR-0012). A view or component keeps its
// markup in a sibling .html file; data-slot marks the places its script fills. Values always
// go in as text, attribute values or DOM properties, never as HTML, so text from the data
// files or from reviewers cannot inject markup.
//
// Templates are loaded once at start-up (loadTemplates), so render() is synchronous.

const loaded = new Map<string, HTMLTemplateElement>();

// loadTemplates fetches js/<name>.html for every name, a path under js/ without the
// extension ('views/home', 'components/lightbox'). The files are part of the executable,
// so this only fails if one is missing: a bug, reported as such.
export async function loadTemplates(...names: string[]): Promise<void> {
  await Promise.all(names.map(async (name) => {
    const res = await fetch(`/js/${name}.html`);
    if (!res.ok) throw new Error(`template ${name}: ${res.status}`);
    const template = document.createElement('template');
    template.innerHTML = await res.text(); // our own file, not data
    loaded.set(name, template);
  }));
}

// render returns a fresh copy of a loaded template, ready to be filled and mounted.
export function render(name: string): Fragment {
  const template = loaded.get(name);
  if (!template) throw new Error(`template ${name} is not loaded`);
  return new Fragment(template.content.cloneNode(true) as DocumentFragment);
}

// Fragment is a copy of a template, an item inside one, or an element already on the page
// (new Fragment(element), to fill part of it later), whose slots can be filled.
// Every method returns the fragment, so calls can be chained. Asking for a slot the markup
// does not have throws: a renamed slot fails loudly instead of leaving a gap on the page.
//
// Items added with add() are marked data-item, and a fragment never looks inside them: an
// item may reuse slot names (label, count) without hiding the slots of the page around it.
//
// Values go in with textContent, setAttribute or a DOM property; prop() refuses the
// properties that parse HTML.
const HTML_PROPERTIES = new Set(['innerHTML', 'outerHTML']);

// Root is what a fragment works on: a copy of a template, or an element.
type Root = DocumentFragment | Element;

export class Fragment {
  root: Root;

  constructor(root: Root) {
    this.root = root;
  }

  // slot is the element of a slot. Its type is the caller's to say (slot<HTMLInputElement>):
  // the markup is in the .html file, out of the compiler's sight.
  slot<E extends HTMLElement = HTMLElement>(name: string): E {
    for (const node of this.root.querySelectorAll<E>(`[data-slot="${name}"]`)) {
      const item = node.closest('[data-item]');
      // items around the root do not count: a fragment may be made over part of an item
      if (!item || !this.root.contains(item) || item === this.root) return node;
    }
    throw new Error(`template has no slot "${name}"`);
  }

  text(name: string, value: string | number | null | undefined): this {
    this.slot(name).textContent = value === null || value === undefined ? '' : String(value);
    return this;
  }

  href(name: string, value: string): this {
    this.slot(name).setAttribute('href', value);
    return this;
  }

  attr(name: string, attribute: string, value: string): this {
    this.slot(name).setAttribute(attribute, value);
    return this;
  }

  // prop sets a DOM property: the state of a control (checked, value, disabled, hidden)
  prop(name: string, property: string, value: unknown): this {
    if (HTML_PROPERTIES.has(property)) throw new Error(`prop cannot set ${property}`);
    (this.slot(name) as unknown as Record<string, unknown>)[property] = value;
    return this;
  }

  // toggle adds the class when on is true and removes it otherwise; an empty class name
  // (a tone that may be none) changes nothing
  toggle(name: string, className: string, on: unknown): this {
    const node = this.slot(name);
    if (className) node.classList.toggle(className, Boolean(on));
    return this;
  }

  on(name: string, event: string, handler: (e: Event) => void): this {
    this.slot(name).addEventListener(event, handler);
    return this;
  }

  // show keeps the slot when visible is true and removes it otherwise
  show(name: string, visible: unknown): this {
    if (!visible) this.slot(name).remove();
    return this;
  }

  // add puts a copy of the <template data-slot="item"> found directly inside the slot list,
  // filled by fill(fragment). Copies go where the slot's first template is, in the order they
  // are added, whatever their template (a list may mix several kinds of item), so markup
  // around the templates stays around the list. Templates stay and are never shown.
  add(list: string, item: string, fill: (copy: Fragment) => void): this {
    const parent = this.slot(list);
    const template = parent.querySelector<HTMLTemplateElement>(`:scope > template[data-slot="${item}"]`);
    if (!template) throw new Error(`slot "${list}" has no item template "${item}"`);
    const copy = new Fragment(template.content.cloneNode(true) as DocumentFragment);
    fill(copy);
    for (const node of copy.root.children) (node as HTMLElement).dataset.item = item;
    // the first template of the list: there is one, the item's own at least
    (parent.querySelector(':scope > template') as HTMLTemplateElement).before(copy.root);
    return this;
  }

  // clear removes what add() put in a list slot, so it can be drawn again; besides its item
  // templates, a list slot holds nothing else (only the spacing between them)
  clear(list: string): this {
    for (const node of [...this.slot(list).childNodes]) {
      if (node.nodeName !== 'TEMPLATE') node.remove();
    }
    return this;
  }

  // append places nodes built in code (el(), for parts that depend on the schema) in a slot
  append(name: string, ...nodes: (Node | string)[]): this {
    this.slot(name).append(...nodes);
    return this;
  }

  // replace puts nodes built in code where the slot is, removing the slot element (a
  // placeholder among siblings that must stay where they are)
  replace(name: string, ...nodes: (Node | string)[]): this {
    this.slot(name).replaceWith(...nodes);
    return this;
  }

  // mount appends the fragment to parent and keeps working on it there, so parts can be
  // drawn again later (a DocumentFragment is empty once appended)
  mount(parent: Element): this {
    parent.append(this.root);
    this.root = parent;
    return this;
  }
}
