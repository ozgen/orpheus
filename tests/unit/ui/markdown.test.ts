import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../../src/ui/markdown.ts';
import { testDocument, descendants, type TestNode } from '../../fixtures/webview/dom.ts';

function render(value: string) {
  const doc = testDocument();
  const previous = globalThis.document;
  globalThis.document = doc as unknown as Document;
  const actions: { kind: string; value: string }[] = [];
  try {
    const node = renderMarkdown(value, {
      openFile: (value) => actions.push({ kind: 'file', value }),
      openExternal: (value) => actions.push({ kind: 'external', value }),
      copyCode: (value) => actions.push({ kind: 'copy', value }),
    }) as unknown as TestNode;
    return { node, actions };
  } finally {
    globalThis.document = previous;
  }
}

test('Markdown produces headings, paragraphs, nested lists, tables and inline/fenced code', () => {
  const { node, actions } = render(
    '# Heading\n\nFirst paragraph.\n\nSecond **bold** paragraph with `code`.\n\n1. First\n2. Second\n   - Nested\n\n| A | B |\n| - | - |\n| one | two |\n\n```ts\nconst x = 1;\n```',
  );
  for (const tag of ['h1', 'p', 'ol', 'ul', 'li', 'table', 'th', 'td', 'strong', 'code', 'pre'])
    assert.ok(descendants(node, (entry) => entry.tagName === tag).length, tag);
  assert.ok(descendants(node, (entry) => entry.className === 'token-keyword').length);
  descendants(node, (entry) => entry.className.includes('copy-code'))[0].dispatch('click');
  assert.deepEqual(actions, [{ kind: 'copy', value: 'const x = 1;' }]);
});

test('HTML, event handlers, unsafe URLs and remote images stay inert', () => {
  const { node, actions } = render(
    '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[run](javascript:alert%281%29) [command](command:workbench.action.terminal.new) [data](data:text/html,test) ![image](https://example.com/track.png) `&lt;img&gt;`',
  );
  assert.equal(
    descendants(node, (entry) => ['script', 'img', 'iframe'].includes(entry.tagName)).length,
    0,
  );
  assert.equal(descendants(node, (entry) => entry.tagName === 'a').length, 0);
  assert.ok(
    descendants(node, (entry) => entry.tagName === 'code' && entry.textContent === '&lt;img&gt;')
      .length,
  );
  assert.deepEqual(actions, []);
});

test('file references show concise names and retain the complete target and line for the host', () => {
  const { node, actions } = render(
    '[source](/Users/developer/project/src/app.ts:42) and `src/other.ts:7` plus src/plain.ts:9. [docs](https://example.com/docs)',
  );
  const links = descendants(node, (entry) => entry.tagName === 'a');
  assert.deepEqual(
    links.map((entry) => entry.textContent),
    ['app.ts:42', 'other.ts:7', 'plain.ts:9', 'docs'],
  );
  for (const link of links) link.dispatch('click');
  assert.deepEqual(
    actions.map((entry) => entry.kind),
    ['file', 'file', 'file', 'external'],
  );
  assert.equal(actions[0].value, '/Users/developer/project/src/app.ts:42');
});

test('an incomplete streamed fence renders as code without interpreting its contents', () => {
  const { node } = render('```html\n<img src=x onerror=alert(1)>');
  assert.equal(descendants(node, (entry) => entry.tagName === 'pre').length, 1);
  assert.ok(node.textContent.includes('<img src=x onerror=alert(1)>'));
});

test('content blocks label all languages, preserve raw whitespace and expose compact accessible copy controls', () => {
  const types = ['', 'text', 'commit', 'ts', 'sh', 'json', 'yaml', 'xml', 'diff', 'patch'];
  const labels = [
    'Plain text',
    'Plain text',
    'commit',
    'ts',
    'Shell',
    'JSON',
    'YAML',
    'XML',
    'Diff',
    'Patch',
  ];
  const raw = '  indented\n\tlong line <tag> & value';
  const { node, actions } = render(
    types.map((type) => `\`\`\`${type}\n${raw}\n\`\`\``).join('\n\n'),
  );
  const blocks = descendants(node, (entry) => entry.className === 'code-block');
  assert.equal(blocks.length, types.length);
  for (const [index, block] of blocks.entries()) {
    assert.equal(
      descendants(block, (entry) => entry.className === 'content-type')[0].textContent,
      labels[index],
    );
    assert.equal(descendants(block, (entry) => entry.tagName === 'code')[0].textContent, raw);
    const button = descendants(block, (entry) => entry.tagName === 'button')[0];
    assert.equal(button.textContent, '');
    assert.equal(button.attributes.get('aria-label'), 'Copy code to clipboard');
    assert.equal(button.title, 'Copy code to clipboard');
    button.dispatch('click');
  }
  assert.deepEqual(
    actions,
    types.map(() => ({ kind: 'copy', value: raw })),
  );
});

test('proposed diff and patch blocks highlight only inert text and keep literal header-like additions', () => {
  const raw = '--- a/file.ts\n+++ b/file.ts\n@@ -1 +1 @@\n--- old text\n+++ new text';
  for (const type of ['diff', 'patch']) {
    const { node, actions } = render(`\`\`\`${type}\n${raw}\n\`\`\``);
    assert.equal(descendants(node, (entry) => entry.tagName === 'code')[0].textContent, raw);
    assert.equal(descendants(node, (entry) => entry.className === 'diff-file-header').length, 2);
    assert.equal(descendants(node, (entry) => entry.className === 'diff-addition').length, 1);
    assert.equal(descendants(node, (entry) => entry.className === 'diff-deletion').length, 1);
    assert.ok(node.textContent.includes('Proposed patch'));
    assert.deepEqual(actions, []);
  }
});
