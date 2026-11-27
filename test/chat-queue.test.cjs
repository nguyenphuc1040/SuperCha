// Sending while an answer is running: queue (default) or interrupt; times on messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../electron/core/store.cjs');
const { ChatService } = require('../electron/services/chatService.cjs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) { if (Date.now() > end) throw new Error('timed out'); await wait(10); }
}

function setup(busySend) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-queue-'));
  const store = new Store(path.join(dir, 'data.json'));
  const project = store.createProject({ folders: [dir] });
  const thread = store.createThread(project.id, { agent: 'claude' });
  if (busySend) store.data.prefs.busySend = busySend;
  const runs = []; // { prompt, finish(), cancelled }
  const orchestrator = {
    runAgent(agent, prompt, opts) {
      return new Promise((resolve) => {
        const r = { prompt, runId: opts.runId, cancelled: false, finish: () => resolve({ ok: true }) };
        runs.push(r);
      });
    },
    cancelRun(runId) { const r = runs.find((x) => x.runId === runId); r.cancelled = true; r.finish(); },
  };
  const events = [];
  const bus = { send: (ch, p) => events.push([ch, p]), publishMessage: () => {} };
  const agents = { assertEnabled() {}, resolveModel: (a, model, effort) => ({ model, effort }), setQuota() {}, refreshQuota: async () => {} };
  const chat = new ChatService({ store, bus, orchestrator, agents, attachments: { validate: () => [] } });
  return { chat, thread, runs, events, store };
}

const base = (thread, text) => ({ threadId: thread.id, text, agent: 'claude' });

test('messages sent while busy wait in order, then go out one by one', async () => {
  const { chat, thread, runs } = setup();
  await chat.send(base(thread, 'one'));
  assert.equal(runs.length, 1);
  const r2 = await chat.send(base(thread, 'two'));
  const r3 = await chat.send(base(thread, 'three'));
  assert.ok(r2.queued && r3.queued);
  assert.deepEqual(chat.summaries()[0].queue.map((q) => q.text), ['two', 'three']);
  assert.equal(thread.messages.filter((m) => m.role === 'user').length, 1, 'queued messages are not in the thread yet');

  runs[0].finish();
  await until(() => runs.length === 2);
  assert.ok(runs[1].prompt.endsWith('two') && !runs[1].prompt.includes('USER: two'), 'sent once, not repeated as history');
  const sent = thread.messages.filter((m) => m.role === 'user');
  assert.equal(sent[1].text, 'two');
  assert.ok(sent[1].queuedAt <= sent[1].ts, 'keeps when it was queued');
  assert.ok(thread.messages.find((m) => m.kind === 'run').doneAt >= thread.messages[0].ts, 'answer gets a reply time');

  chat.unqueue(thread.id, chat.summaries()[0].queue[0].id);
  runs[1].finish();
  await wait(150);
  assert.equal(runs.length, 2, 'removed message is not sent');
});

test('Stop clears the queue', async () => {
  const { chat, thread, runs } = setup();
  await chat.send(base(thread, 'one'));
  await chat.send(base(thread, 'two'));
  chat.stop(thread.id);
  await wait(150);
  assert.equal(runs.length, 1);
  assert.deepEqual(chat.summaries()[0].queue, []);
});

test('interrupt mode stops the current answer and sends right away', async () => {
  const { chat, thread, runs } = setup('interrupt');
  await chat.send(base(thread, 'one'));
  const r = await chat.send(base(thread, 'two'));
  assert.ok(!r.queued);
  assert.ok(runs[0].cancelled, 'first answer was stopped');
  assert.equal(runs[1].prompt.endsWith('two'), true);
  assert.equal(thread.messages.find((m) => m.kind === 'run').status, 'stopped');
});
