// Reject HTML string insertion to expose unsafe rendering in tests.
export class TestNode {
  style: Record<string, string> = {};
  tagName: string;
  childNodes: TestNode[] = [];
  parentElement: TestNode | null = null;
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, ((event: { preventDefault(): void; target: TestNode }) => void)[]>();
  className = '';
  value = '';
  hidden = false;
  disabled = false;
  open = false;
  checked = false;
  title = '';
  href = '';
  type = '';
  scrollTop = 0;
  scrollHeight = 100;
  clientHeight = 100;
  selectionStart = 0;
  private content = '';
  constructor(tag: string) {
    this.tagName = tag;
  }
  get children(): TestNode[] {
    return this.childNodes.filter((node) => !node.tagName.startsWith('#'));
  }
  get firstElementChild(): TestNode {
    return this.children[0];
  }
  get lastElementChild(): TestNode {
    return this.children.at(-1)!;
  }
  contains(node: TestNode): boolean {
    return this === node || this.childNodes.some((child) => child.contains(node));
  }
  get textContent(): string {
    return this.content + this.childNodes.map((node) => node.textContent).join('');
  }
  set textContent(value: string) {
    this.replaceChildren();
    this.content = value;
  }
  set innerHTML(_value: string) {
    throw new Error('HTML insertion is prohibited');
  }
  get classList() {
    return {
      add: (value: string) => {
        this.className += ` ${value}`;
      },
      toggle: (value: string, active: boolean) => {
        const classes = new Set(this.className.split(/\s/));
        if (active) classes.add(value);
        else classes.delete(value);
        this.className = [...classes].join(' ');
      },
    };
  }
  appendChild(node: TestNode): TestNode {
    if (node.tagName === '#fragment') {
      for (const child of [...node.childNodes]) this.appendChild(child);
      return node;
    }
    node.remove();
    this.childNodes.push(node);
    node.parentElement = this;
    if (this.tagName === 'select' && !this.value) this.value = node.value;
    return node;
  }
  append(...nodes: (TestNode | string)[]): void {
    for (const node of nodes) this.appendChild(typeof node === 'string' ? text(node) : node);
  }
  insertBefore(node: TestNode, before: TestNode | null): TestNode {
    node.remove();
    const index = before ? this.childNodes.indexOf(before) : -1;
    if (index < 0) this.childNodes.push(node);
    else this.childNodes.splice(index, 0, node);
    node.parentElement = this;
    return node;
  }
  remove(): void {
    if (this.parentElement) {
      const siblings = this.parentElement.childNodes;
      siblings.splice(siblings.indexOf(this), 1);
      this.parentElement = null;
    }
  }
  replaceChildren(...nodes: TestNode[]): void {
    for (const child of this.childNodes) child.parentElement = null;
    this.childNodes = [];
    this.content = '';
    this.append(...nodes);
  }
  setAttribute(name: string, value: string): void {
    if (/^on/i.test(name)) throw new Error('Executable attributes are prohibited');
    this.attributes.set(name, value);
    if (name === 'href') this.href = value;
  }
  addEventListener(
    name: string,
    callback: (event: { preventDefault(): void; target: TestNode }) => void,
  ): void {
    const listeners = this.listeners.get(name) ?? [];
    listeners.push(callback);
    this.listeners.set(name, listeners);
  }
  dispatch(name: string): void {
    for (const listener of this.listeners.get(name) ?? [])
      listener({ preventDefault() {}, target: this });
  }
  setSelectionRange(start: number): void {
    this.selectionStart = start;
  }
}
function text(value: string): TestNode {
  const node = new TestNode('#text');
  node.textContent = value;
  return node;
}
export function descendants(node: TestNode, match: (node: TestNode) => boolean): TestNode[] {
  return node.childNodes.flatMap((child) => [
    ...(match(child) ? [child] : []),
    ...descendants(child, match),
  ]);
}
export function testDocument() {
  const body = new TestNode('body');
  const ids = new Map<string, TestNode>();
  return {
    body,
    createElement: (tag: string) => {
      if (['script', 'iframe', 'object', 'embed', 'svg', 'style', 'img'].includes(tag))
        throw new Error(`Unsafe element: ${tag}`);
      return new TestNode(tag);
    },
    createTextNode: text,
    createDocumentFragment: () => new TestNode('#fragment'),
    getElementById: (id: string) => {
      if (!ids.has(id)) {
        const node = new TestNode(
          id === 'agent-select' ? 'select' : id === 'prompt' ? 'textarea' : 'div',
        );
        ids.set(id, node);
        body.appendChild(node);
      }
      return ids.get(id)!;
    },
    querySelectorAll: (selector: string) =>
      selector === '[data-elapsed-start]'
        ? descendants(body, (node) => !!node.dataset.elapsedStart)
        : [],
  };
}
