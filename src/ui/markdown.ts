import { iconButton } from './contentControls.ts';
import { marked, type Token, type Tokens } from 'marked';
import { parseFileReference, fileReferenceLabel, externalLink } from './fileReferences.ts';

export interface MarkdownActions {
  openFile: (value: string) => void;
  openExternal: (url: string) => void;
  copyCode: (code: string, button?: HTMLButtonElement) => void;
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, name: string) => {
    const known: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    if (known[name.toLowerCase()]) return known[name.toLowerCase()];
    const point =
      name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

function fileLink(value: string, actions: MarkdownActions): HTMLAnchorElement | undefined {
  const reference = parseFileReference(value);
  if (!reference) return undefined;
  const link = document.createElement('a');
  link.href = '#';
  link.className = 'file-reference';
  link.textContent = fileReferenceLabel(reference);
  link.title = value;
  link.addEventListener('click', (event) => {
    event.preventDefault();
    actions.openFile(value);
  });
  return link;
}

function appendText(parent: Node, value: string, actions: MarkdownActions): void {
  const text = decodeEntities(value);
  const pattern =
    /(?:[a-zA-Z]:[\\/]|\/?(?:[\w.@-]+[\\/])*)[\w.@-]+\.[a-zA-Z\d_-]+(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L?\d+)?)?/g;
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index!;
    if (index > 0 && /[\w:/]/.test(text[index - 1])) continue;
    if (!/[\\/]/.test(match[0]) && !/[:#]L?\d/.test(match[0])) continue;
    const link = fileLink(match[0], actions);
    if (!link) continue;
    parent.appendChild(document.createTextNode(text.slice(start, index)));
    parent.appendChild(link);
    start = index + match[0].length;
  }
  parent.appendChild(document.createTextNode(text.slice(start)));
}

function highlight(code: HTMLElement, value: string, language: string): void {
  // Small, lexical-only highlighting for common response languages; text always stays inert.
  const supported = /^(?:json|javascript|js|typescript|ts|python|py|bash|sh|shell)$/i.test(
    language,
  );
  if (/^(diff|patch)$/i.test(language)) {
    let inHunk = false;
    for (const line of value.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
      const span = document.createElement('span');
      if (line.startsWith('diff --git ')) inHunk = false;
      span.className = line.startsWith('@@')
        ? 'diff-hunk'
        : !inHunk && (line.startsWith('+++ ') || line.startsWith('--- '))
          ? 'diff-file-header'
          : line.startsWith('+')
            ? 'diff-addition'
            : line.startsWith('-')
              ? 'diff-deletion'
              : 'diff-context';
      if (line.startsWith('@@')) inHunk = true;
      span.textContent = line;
      code.appendChild(span);
    }
    return;
  }
  if (!supported) {
    code.textContent = value;
    return;
  }
  const pattern =
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\/\/[^\n]*|#[^\n]*)|\b(const|let|var|function|return|if|else|for|while|class|import|from|export|async|await|true|false|null|None|def|print|echo|sudo|npm|git)\b|\b\d+(?:\.\d+)?\b/g;
  let start = 0;
  for (const match of value.matchAll(pattern)) {
    code.appendChild(document.createTextNode(value.slice(start, match.index)));
    const span = document.createElement('span');
    span.className = match[1]
      ? 'token-string'
      : match[2]
        ? 'token-comment'
        : match[3]
          ? 'token-keyword'
          : 'token-number';
    span.textContent = match[0];
    code.appendChild(span);
    start = match.index! + match[0].length;
  }
  code.appendChild(document.createTextNode(value.slice(start)));
}

export function codeBlock(
  value: string,
  language: string,
  actions: MarkdownActions,
  state?: 'added' | 'deleted' | 'reported' | 'proposed',
): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'code-block';
  const toolbar = document.createElement('div');
  toolbar.className = 'code-toolbar';
  const label = document.createElement('span');
  const type = language.trim();
  label.textContent =
    (
      {
        text: 'Plain text',
        txt: 'Plain text',
        plaintext: 'Plain text',
        sh: 'Shell',
        shell: 'Shell',
        bash: 'Shell',
        json: 'JSON',
        yaml: 'YAML',
        yml: 'YAML',
        xml: 'XML',
        diff: 'Diff',
        patch: 'Patch',
      } as Record<string, string>
    )[type.toLowerCase()] ??
    (type || 'Plain text');
  label.className = 'content-type';
  toolbar.appendChild(label);
  if (state || /^(diff|patch)$/i.test(type)) {
    const status = document.createElement('span');
    status.className = 'content-state';
    status.textContent =
      state === 'added'
        ? 'Added content'
        : state === 'deleted'
          ? 'Deleted content'
          : state === 'reported'
            ? 'Provider patch'
            : 'Proposed patch';
    toolbar.appendChild(status);
  }
  const copy = iconButton('Copy code to clipboard');
  copy.classList.add('copy-code');
  copy.addEventListener('click', () => actions.copyCode(value, copy));
  toolbar.appendChild(copy);
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  if (state === 'added' || state === 'deleted') {
    const content = document.createElement('span');
    content.className = state === 'added' ? 'diff-addition' : 'diff-deletion';
    content.textContent = value;
    code.appendChild(content);
  } else highlight(code, value, language);
  pre.appendChild(code);
  wrapper.append(toolbar, pre);
  return wrapper;
}

function renderTokens(parent: Node, tokens: Token[], actions: MarkdownActions, depth = 0): void {
  for (const token of tokens) {
    if (depth > 64) {
      parent.appendChild(document.createTextNode(token.raw));
      continue;
    }
    const add = (tag: string, children?: Token[]) => {
      const element = document.createElement(tag);
      parent.appendChild(element);
      if (children) renderTokens(element, children, actions, depth + 1);
      return element;
    };
    switch (token.type) {
      case 'space':
      case 'def':
        break;
      case 'heading':
        add(`h${Math.min(6, Math.max(1, (token as Tokens.Heading).depth))}`, token.tokens);
        break;
      case 'paragraph':
        add('p', token.tokens);
        break;
      case 'text':
      case 'escape':
        if ('tokens' in token && token.tokens)
          renderTokens(parent, token.tokens, actions, depth + 1);
        else appendText(parent, String(token.text ?? token.raw), actions);
        break;
      case 'strong':
        add('strong', token.tokens);
        break;
      case 'em':
        add('em', token.tokens);
        break;
      case 'del':
        add('del', token.tokens);
        break;
      case 'blockquote':
        add('blockquote', token.tokens);
        break;
      case 'br':
        add('br');
        break;
      case 'hr':
        add('hr');
        break;
      case 'codespan': {
        const code = add('code');
        const value = token.text;
        code.appendChild(fileLink(value, actions) ?? document.createTextNode(value));
        break;
      }
      case 'code':
        parent.appendChild(codeBlock(token.text, String(token.lang ?? '').split(/\s/)[0], actions));
        break;
      case 'list': {
        const list = token as Tokens.List;
        const element = add(list.ordered ? 'ol' : 'ul');
        if (list.ordered && typeof list.start === 'number')
          element.setAttribute('start', String(list.start));
        for (const item of list.items) {
          const li = document.createElement('li');
          element.appendChild(li);
          if (item.task) {
            const box = document.createElement('input');
            box.type = 'checkbox';
            box.checked = item.checked ?? false;
            box.disabled = true;
            li.appendChild(box);
          }
          renderTokens(li, item.tokens, actions, depth + 1);
        }
        break;
      }
      case 'table': {
        const table = token as Tokens.Table;
        const scroll = add('div');
        scroll.className = 'table-scroll';
        const element = document.createElement('table');
        scroll.appendChild(element);
        const head = document.createElement('thead');
        const body = document.createElement('tbody');
        element.append(head, body);
        for (const [index, cells] of [table.header, ...table.rows].entries()) {
          const row = document.createElement('tr');
          (index === 0 ? head : body).appendChild(row);
          cells.forEach((cell, column) => {
            const td = document.createElement(index === 0 ? 'th' : 'td');
            if (table.align[column]) td.className = `align-${table.align[column]}`;
            renderTokens(td, cell.tokens, actions, depth + 1);
            row.appendChild(td);
          });
        }
        break;
      }
      case 'link': {
        const file = fileLink(token.href, actions);
        if (file) {
          parent.appendChild(file);
          break;
        }
        const url = externalLink(token.href);
        if (!url) {
          renderTokens(parent, token.tokens ?? [], actions, depth + 1);
          break;
        }
        const link = add('a', token.tokens);
        link.setAttribute('href', url);
        link.setAttribute('rel', 'noreferrer noopener');
        link.addEventListener('click', (event) => {
          event.preventDefault();
          actions.openExternal(url);
        });
        break;
      }
      case 'image':
        appendText(parent, token.text || 'Image', actions);
        break;
      case 'html':
        parent.appendChild(document.createTextNode(token.text ?? token.raw));
        break;
      default:
        appendText(parent, String(token.raw ?? ''), actions);
    }
  }
}

export function renderMarkdown(value: string, actions: MarkdownActions): DocumentFragment {
  const result = document.createDocumentFragment();
  renderTokens(result, marked.lexer(value, { gfm: true, breaks: false }), actions);
  return result;
}

interface RenderedBlock {
  raw: string;
  separator: boolean;
  signature: string;
  nodes: Node[];
}
const renderedBlocks = new WeakMap<HTMLElement, RenderedBlock[]>();

// Preserve completed blocks, including focus and copy handlers. Re-lex the growing
// suffix; reference definitions can change earlier links, so re-lex those in full.
export function updateMarkdown(root: HTMLElement, value: string, actions: MarkdownActions): void {
  const previous = renderedBlocks.get(root) ?? [];
  const next: RenderedBlock[] = [];
  let offset = 0;
  // A blank line between top-level blocks isolates completed paragraphs and fences.
  // Leave two trailing blocks open for lists/tables. Reference links require global context.
  if (!value.includes('[') && !value.includes('\r') && previous.length > 3) {
    const priorText = previous.map((block) => block.raw).join('');
    if (value.startsWith(priorText)) {
      let boundary = previous.length - 3;
      while (boundary >= 0 && !previous[boundary].separator) boundary--;
      for (let i = 0; i <= boundary; i++) {
        next.push(previous[i]);
        offset += previous[i].raw.length;
      }
    }
  }
  for (const token of marked.lexer(value.slice(offset), { gfm: true, breaks: false })) {
    const signature = JSON.stringify(token);
    const prior = previous[next.length];
    if (prior?.signature === signature) {
      next.push(prior);
      continue;
    }
    const fragment = document.createDocumentFragment();
    renderTokens(fragment, [token], actions);
    const nodes = Array.from(fragment.childNodes) as Node[];
    const before = prior?.nodes[0],
      after = nodes[0];
    if (
      before?.nodeName === 'P' &&
      after?.nodeName === 'P' &&
      before.childNodes.length === 1 &&
      after.childNodes.length === 1 &&
      before.firstChild?.nodeType === 3 &&
      after.firstChild?.nodeType === 3 &&
      after.textContent?.startsWith(before.textContent ?? '')
    ) {
      (before.firstChild as Text).appendData(
        after.textContent.slice(before.textContent?.length ?? 0),
      );
      nodes[0] = before;
    }
    next.push({
      signature,
      nodes,
      raw: token.raw,
      separator: token.type === 'space' && token.raw.includes('\n\n'),
    });
  }
  const nodes = next.flatMap((block) => block.nodes);
  nodes.forEach((node, i) => {
    if (root.childNodes[i] !== node) root.insertBefore(node, root.childNodes[i] ?? null);
  });
  while (root.childNodes.length > nodes.length)
    root.childNodes[root.childNodes.length - 1].remove();
  renderedBlocks.set(root, next);
}
