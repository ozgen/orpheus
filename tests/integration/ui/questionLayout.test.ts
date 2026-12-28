import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderChatHtml } from '../../../src/ui/chatWebviewHtml.ts';

// Execute in the real webview markup with a synthetic reply and no provider.
function checkPicker() {
  const content = Array(3)
    .fill(
      'What regional availability model should the service target?\n\n' +
        '- One write region across multiple availability zones, with cross-region disaster recovery (recommended)\n' +
        '- Multiple active regions with one home region per payment\n' +
        '- Multiple active regions that can each accept writes for the same payment',
    )
    .join('\n\n');
  const state = {
    sessionId: 'session',
    accounts: [],
    view: 'chat',
    tasks: [],
    pendingApprovals: [],
    agents: [{ id: 'a', alias: 'coder', provider: 'codex', accountId: 'account' }],
    history: [{ taskId: 't', role: 'assistant', content, agentId: 'a' }],
  };
  window.dispatchEvent(new MessageEvent('message', { data: { type: 'state', state } }));
  const get = (selector: string) => document.querySelector<HTMLElement>(selector)!;
  const results = [];
  for (let page = 0; page < 3; page++) {
    const body = get('.choice-body');
    const action = get('.choice-controls button:last-child');
    const before = action.getBoundingClientRect();
    const choices = Array.from(body.querySelectorAll('button.approval-option'));
    const fits =
      choices.length === 3 &&
      choices.every((choice) => choice.scrollHeight <= choice.clientHeight + 1);
    body.scrollTop = body.scrollHeight;
    results.push({
      label: action.textContent,
      visible:
        fits &&
        before.height > 0 &&
        before.top >= body.getBoundingClientRect().bottom &&
        before.bottom <= get('#reply-choices').getBoundingClientRect().bottom &&
        before.bottom <= innerHeight &&
        before.right <= innerWidth &&
        before.bottom === action.getBoundingClientRect().bottom,
      scrolls: body.scrollTop > 0,
    });
    get('.choice-body button').click();
    if (page < 2) action.click();
  }
  parent.postMessage({ width: innerWidth, results }, '*');
}

test(
  'question navigation stays visible while long choices scroll in VS Code sidebar sizes',
  {
    skip: !process.env.CHROME_BIN && !(process.env.GITHUB_ACTIONS && process.platform === 'linux'),
  },
  () => {
    const dir = mkdtempSync(join(tmpdir(), 'orpheus-layout-'));
    try {
      for (const file of ['chat.css', 'chat.js', 'markdown.js'])
        copyFileSync(join('media', file), join(dir, file));
      const html = renderChatHtml({
        cssUri: 'chat.css',
        jsUri: 'chat.js',
        markdownUri: 'markdown.js',
        logoUri: '',
        cspSource: 'file:',
      });
      writeFileSync(
        join(dir, 'chat.html'),
        html
          .replace(
            '<head>',
            `<head>
 <style>body{--vscode-font-size:14px;--vscode-font-family:Arial;--vscode-panel-border:gray;--vscode-focusBorder:blue}</style>
 <script>window.acquireVsCodeApi=()=>({getState:()=>({}),setState(){},postMessage(){}})</script>`,
          )
          .replace('</body>', '<script src="check.js"></script></body>'),
      );
      writeFileSync(join(dir, 'check.js'), `(${checkPicker.toString()})()`);
      const sizes = [
        [510, 950],
        [320, 600],
        [260, 460],
      ];
      writeFileSync(
        join(dir, 'test.html'),
        `<body><script>onmessage=e=>{const out=document.createElement('pre');out.textContent=JSON.stringify(e.data);document.body.append(out)}</script>` +
          sizes
            .map(([w, h]) => `<iframe width="${w}" height="${h}" src="chat.html"></iframe>`)
            .join(''),
      );
      const output = execFileSync(
        process.env.CHROME_BIN || 'google-chrome',
        [
          '--headless',
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-networking',
          '--user-data-dir=' + join(dir, 'profile'),
          '--virtual-time-budget=1500',
          '--dump-dom',
          pathToFileURL(join(dir, 'test.html')).href,
        ],
        { encoding: 'utf8', timeout: 60000 },
      );
      const reports = Array.from(output.matchAll(/<pre>(.*?)<\/pre>/g), (m) => JSON.parse(m[1]));
      for (const [width] of sizes) {
        const report = reports.find((r) => r.width === width);
        assert.ok(report, output);
        assert.deepEqual(
          report.results.map((r: { label: string }) => r.label),
          ['Next', 'Next', 'Review answers'],
        );
        for (const result of report.results) {
          assert.ok(result.visible, JSON.stringify(report));
          if (width <= 320) assert.ok(result.scrolls, JSON.stringify(report));
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
