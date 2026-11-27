// Attachments: storage, validation, how each CLI receives them, and images found in answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Attachments } = require('../electron/core/attachments.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const { AGENTS } = require('../electron/agents/index.cjs');
const { findImagePaths } = require('../electron/core/messages.cjs');
const { ChatService } = require('../electron/services/chatService.cjs');

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9sAAAAASUVORK5CYII=';

test('attachments are copied into the app folder and validated', async () => {
  const dir = tmp('att-');
  const a = new Attachments(dir);
  const img = await a.saveDataUrl(PNG, 'screen.png');
  assert.equal(img.kind, 'image');
  assert.ok(img.path.startsWith(path.join(dir, 'attachments')));
  const src = path.join(dir, 'notes.txt'); fs.writeFileSync(src, 'hello');
  const [file] = await a.saveFiles([src]);
  assert.equal(file.kind, 'file');
  assert.equal(path.basename(file.path), 'notes.txt', 'original name kept');
  // Paths outside the attachments folder are rejected (the window cannot point at arbitrary files).
  assert.deepEqual(a.validate([{ path: src }, { path: img.path }, { path: file.path }]).map((x) => x.kind), ['image', 'file']);
  await assert.rejects(() => a.saveDataUrl('not-a-data-url'), /không hợp lệ/);
});

test('each CLI gets images natively and other files by path', async () => {
  const dir = tmp('att-run-');
  const a = new Attachments(dir);
  const img = await a.saveDataUrl(PNG, 'x.png');
  const src = path.join(dir, 'spec.md'); fs.writeFileSync(src, '# spec');
  const [doc] = await a.saveFiles([src]);
  const o = new Orchestrator({ runner: {}, permissions: {} });

  const c1 = { cwd: dir, extraDirs: [] };
  const prompt = o.applyAttachments(AGENTS.claude, c1, 'review', [img, doc]);
  assert.deepEqual(c1.images.map((x) => x.path), [img.path]);
  assert.ok(c1.extraDirs.includes(path.dirname(doc.path)), 'agent may read the attachment folder');
  assert.match(prompt, /spec\.md: /);
  assert.ok(!prompt.includes(img.path), 'native images are not listed as paths');

  const claude = AGENTS.claude.build('review', { images: c1.images });
  assert.deepEqual(claude.args.slice(1, 3), ['--input-format', 'stream-json']);
  const turn = JSON.parse(claude.stdin);
  assert.deepEqual(turn.message.content.map((b) => b.type), ['text', 'image']);
  assert.equal(turn.message.content[1].source.media_type, 'image/png');

  const codex = AGENTS.codex.build('review', { images: c1.images, sessionId: 's1' }).args;
  assert.deepEqual(codex.slice(codex.indexOf('-i'), codex.indexOf('-i') + 2), ['-i', img.path]);
  assert.deepEqual(codex.slice(-2), ['s1', '-']);

  const c2 = { cwd: dir };
  const custom = require('../electron/agents/custom.cjs').customAgent('x', { command: 'x' });
  assert.match(o.applyAttachments(custom, c2, 'p', [img]), /x\.png: /, 'CLIs without image input get the path');
  assert.equal(c2.images, undefined);
});

test('image paths in an answer are found and shown when the file exists', () => {
  assert.deepEqual(
    findImagePaths('Created `Assets/Sprites/icon.png`, see [shot](out/shot.jpg) and C:/tmp/a.webp. ![x](skip.png) https://x.com/y.png'),
    ['Assets/Sprites/icon.png', 'out/shot.jpg', 'C:/tmp/a.webp'],
  );
  const proj = tmp('att-proj-');
  fs.mkdirSync(path.join(proj, 'Assets'));
  fs.writeFileSync(path.join(proj, 'Assets', 'icon.png'), Buffer.from(PNG.split(',')[1], 'base64'));
  const chat = new ChatService({ store: {}, bus: {}, orchestrator: {}, agents: {} });
  const msg = { blocks: [{ type: 'text', text: 'Done: `Assets/icon.png` and `Assets/missing.png`' }] };
  chat.addMentionedImages(msg, { cwd: proj, extraDirs: [] });
  assert.deepEqual(msg.blocks.filter((b) => b.type === 'image').map((b) => b.src), [path.join(proj, 'Assets', 'icon.png')]);
});

test('URL-style local paths from Codex are recognised, old messages are scanned on open', () => {
  assert.deepEqual(findImagePaths('[Tải ảnh](/C:/Game/output/house%20v2.png) and file:///D:/x/y.jpg'), ['C:/Game/output/house v2.png', 'D:/x/y.jpg']);
  const proj = tmp('att-open-');
  fs.mkdirSync(path.join(proj, 'output'));
  const img = path.join(proj, 'output', 'house.png');
  fs.writeFileSync(img, Buffer.from(PNG.split(',')[1], 'base64'));
  const link = `/${proj.split(path.sep).join('/')}/output/house.png`;
  const thread = { id: 't', projectId: 'p', messages: [{ id: 'm', kind: 'run', status: 'done', blocks: [{ type: 'text', text: `[Tải ảnh phiên bản 2](${link}).` }] }] };
  let saved = 0;
  const store = { thread: () => thread, project: () => ({ path: proj, folders: [proj] }), save: () => saved++ };
  const chat = new ChatService({ store, bus: {}, orchestrator: {}, agents: {} });
  const t = chat.getThread('t');
  assert.deepEqual(t.messages[0].blocks.filter((b) => b.type === 'image').map((b) => path.resolve(b.src)), [path.resolve(img)]);
  assert.equal(saved, 1);
  chat.getThread('t');
  assert.equal(saved, 1, 'scanned only once');
});
