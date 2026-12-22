import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileStorage } from '../../../src/storage/storage.ts';
import { AccountStore } from '../../../src/accounts/accounts.ts';
import { AgentStore } from '../../../src/agents/agents.ts';
import { SessionStore } from '../../../src/sessions/sessions.ts';
import { Orchestration } from '../../../src/orchestration/orchestration.ts';
import { createFakeCodexAdapter } from './fakes/fakeCodexAdapter.ts';
import type { AttachmentRef } from '../../../src/sessions/attachments.types.ts';

const imageAttachment: AttachmentRef = {
  id: 'img-1',
  originalName: 'screenshot.png',
  kind: 'image',
  mimeType: 'image/png',
  sizeBytes: 10,
  storagePath: '/tmp/img-1.png',
  status: 'ready',
  addedAt: '2026-12-22T00:00:00.000Z',
};

function buildPdfBytes(objects: string[]): Buffer {
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++)
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function textPdfBytes(text: string): Buffer {
  const content = `BT /F1 24 Tf 50 700 Td (${text}) Tj ET`;
  return buildPdfBytes([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ]);
}

function textlessPdfBytes(): Buffer {
  return buildPdfBytes([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>',
    '<< /Length 0 >>\nstream\n\nendstream',
  ]);
}

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'orpheus-test-'));
  const storage = new FileStorage(dir);
  const accounts = new AccountStore(storage);
  const agents = new AgentStore(storage, accounts);
  const sessions = new SessionStore(storage);
  await accounts.create({ id: 'acc-1', provider: 'codex', label: 'Primary', credentialHandle: {} });
  await agents.create({ id: 'agent-1', alias: 'cox', accountId: 'acc-1', provider: 'codex' });
  const agent = (await agents.get('agent-1'))!;
  await sessions.create('session-1');
  await sessions.setWorkspacePath('session-1', dir);
  return { dir, agents, sessions, agent };
}

test('enqueue stores attachments on the created task and they reach submitPrompt as PromptAttachments', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    const task = await orchestration.enqueue('session-1', agent.id, 'look at this', [
      imageAttachment,
    ]);
    assert.deepEqual(task.attachments, [imageAttachment]);
    for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
      /* drain */
    }
    assert.equal(adapter.calls.length, 1);
    assert.deepEqual(adapter.calls[0].options?.attachments, [
      {
        path: imageAttachment.storagePath,
        originalName: imageAttachment.originalName,
        mimeType: imageAttachment.mimeType,
        kind: 'image',
      },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an attachment kind the adapter never declared support for throws rather than silently sending without it', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const adapter = createFakeCodexAdapter({ attachments: { images: false, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'look at this', [imageAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* should throw before completing */
      }
    }, /does not support image attachments/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an adapter with no attachments capability at all rejects any attachment-bearing task', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const adapter = createFakeCodexAdapter();
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'look at this', [imageAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* should throw before completing */
      }
    }, /does not support image attachments/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('retrying a failed attachment-bearing task resubmits the same attachments', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    let shouldFail = true;
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const originalSubmit = adapter.submitPrompt.bind(adapter);
    adapter.submitPrompt = async (threadRef, prompt, options) => {
      if (shouldFail) {
        shouldFail = false;
        throw new Error('transient failure');
      }
      return originalSubmit(threadRef, prompt, options);
    };
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'look at this', [imageAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* fails once */
      }
    });
    const failed = (await sessions.get('session-1'))?.tasks?.[0];
    assert.equal(failed?.status, 'failed');

    // A queued failure pauses the agent's queue (never silently auto-resumes); retrying a
    // queued task re-queues it but still requires an explicit resume, same as the real UI.
    await sessions.setQueuePaused('session-1', agent.id, false);
    for await (const _e of orchestration.retry('session-1', failed!.id)) {
      /* retried */
    }
    const retried = (await sessions.get('session-1'))?.tasks?.[0];
    assert.equal(retried?.status, 'completed');
    assert.deepEqual(retried?.attachments, [imageAttachment]);
    assert.deepEqual(retried?.previousAttempts?.[0]?.attachments, [imageAttachment]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a pdf attachment is sent unchanged to a provider with native pdf support', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const pdfPath = join(dir, 'probe.pdf');
    await writeFile(pdfPath, textPdfBytes('irrelevant'));
    const pdfAttachment: AttachmentRef = {
      id: 'pdf-1',
      originalName: 'doc.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: pdfPath,
      status: 'ready',
      addedAt: '2026-12-22T00:00:00.000Z',
    };
    const adapter = createFakeCodexAdapter({
      attachments: { images: true, text: true, pdf: true },
    });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'read this', [pdfAttachment]);
    for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
      /* drain */
    }
    assert.deepEqual(adapter.calls[0].options?.attachments, [
      { path: pdfPath, originalName: 'doc.pdf', mimeType: 'application/pdf', kind: 'pdf' },
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a pdf sent to a provider without native pdf support falls back to local text extraction, and the temp file is cleaned up', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const pdfPath = join(dir, 'probe.pdf');
    await writeFile(pdfPath, textPdfBytes('Codeword PTARMIGAN-3'));
    const pdfAttachment: AttachmentRef = {
      id: 'pdf-2',
      originalName: 'doc.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: pdfPath,
      status: 'ready',
      addedAt: '2026-12-22T00:00:00.000Z',
    };
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'read this', [pdfAttachment]);
    for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
      /* drain */
    }
    const sent = adapter.calls[0].options?.attachments?.[0];
    assert.equal(sent?.kind, 'text');
    assert.match(sent!.originalName, /doc\.pdf \(extracted text\)/);
    assert.notEqual(sent?.path, pdfPath);
    // The extracted text itself was readable at call time...
    assert.ok(sent?.path);
    // ...but the ephemeral temp file is removed once the turn finishes.
    await assert.rejects(access(sent!.path));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a pdf with no extractable text layer is rejected with a clear reason, never silently sent empty', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const pdfPath = join(dir, 'scanned.pdf');
    await writeFile(pdfPath, textlessPdfBytes());
    const pdfAttachment: AttachmentRef = {
      id: 'pdf-3',
      originalName: 'scanned.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: pdfPath,
      status: 'ready',
      addedAt: '2026-12-22T00:00:00.000Z',
    };
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'read this', [pdfAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* should throw before completing */
      }
    }, /scanned document/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an attachment-resolution failure (e.g. PDF extraction) pauses the queue, keeps the attachment on the failed task, and retry resubmits it once the underlying issue is fixed', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const pdfPath = join(dir, 'scanned.pdf');
    await writeFile(pdfPath, textlessPdfBytes());
    const pdfAttachment: AttachmentRef = {
      id: 'pdf-5',
      originalName: 'scanned.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: pdfPath,
      status: 'ready',
      addedAt: '2026-12-22T00:00:00.000Z',
    };
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'read this', [pdfAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* fails during attachment resolution, before submitPrompt is ever called */
      }
    }, /scanned document/);
    assert.equal(adapter.calls.length, 0);

    const failed = (await sessions.get('session-1'))?.tasks?.[0];
    assert.equal(failed?.status, 'failed');
    assert.deepEqual(failed?.attachments, [pdfAttachment]);
    assert.equal((await sessions.get('session-1'))?.queuePaused?.[agent.id], true);

    // Fix the underlying issue (here: the PDF itself gains a real text layer) and retry —
    // mirrors what a user does in the UI after an attachment-related failure.
    await writeFile(pdfPath, textPdfBytes('Codeword RESUBMIT-6'));
    await sessions.setQueuePaused('session-1', agent.id, false);
    for await (const _e of orchestration.retry('session-1', failed!.id)) {
      /* retried */
    }
    const retried = (await sessions.get('session-1'))?.tasks?.[0];
    assert.equal(retried?.status, 'completed');
    assert.deepEqual(retried?.attachments, [pdfAttachment]);
    assert.deepEqual(retried?.previousAttempts?.[0]?.attachments, [pdfAttachment]);
    const sent = adapter.calls[0].options?.attachments?.[0];
    assert.equal(sent?.kind, 'text');
    assert.match(sent!.originalName, /scanned\.pdf \(extracted text\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a pdf sent to a provider with neither native pdf nor text support is refused, not extracted anyway', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    const pdfPath = join(dir, 'probe.pdf');
    await writeFile(pdfPath, textPdfBytes('irrelevant'));
    const pdfAttachment: AttachmentRef = {
      id: 'pdf-4',
      originalName: 'doc.pdf',
      kind: 'pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      storagePath: pdfPath,
      status: 'ready',
      addedAt: '2026-12-22T00:00:00.000Z',
    };
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: false } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
    );
    await orchestration.enqueue('session-1', agent.id, 'read this', [pdfAttachment]);
    await assert.rejects(async () => {
      for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
        /* should throw before completing */
      }
    }, /does not support pdf attachments/);
    assert.equal(adapter.calls.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('delegate never forwards the parent task attachments to the delegated sub-agent', async () => {
  const { dir, agents, sessions, agent } = await setup();
  try {
    await agents.create({
      id: 'agent-2',
      alias: 'coxreviewer',
      accountId: 'acc-1',
      provider: 'codex',
      delegationAuthorization: 'allow',
    });
    const adapter = createFakeCodexAdapter({ attachments: { images: true, text: true } });
    const orchestration = new Orchestration(
      agents,
      sessions,
      () => adapter,
      async () => [],
      async () => true,
    );
    await orchestration.enqueue('session-1', agent.id, 'delegate this', [imageAttachment]);
    for await (const _e of orchestration.drainQueue('session-1', agent.id)) {
      /* parent turn completes */
    }
    for await (const _e of orchestration.delegate(
      'session-1',
      'cox',
      'coxreviewer',
      'please review',
    )) {
      /* delegated turn completes */
    }
    const delegatedCall = adapter.calls[adapter.calls.length - 1];
    assert.equal(delegatedCall.options?.attachments, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
