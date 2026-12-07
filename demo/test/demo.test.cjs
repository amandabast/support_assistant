const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createDemoServer } = require('../server.cjs');

async function start(t, opts) {
  const server = createDemoServer(opts);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}
async function suggest(root, caseId, extra) {
  return fetch(root + '/api/suggest', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...extra },
    body: JSON.stringify({ caseId, fakeKey: 'unused' })
  });
}
test('serves fixtures without a key and reports that recommendations require the agent', async t => {
  const root = await start(t);
  const page = await fetch(root);
  assert.match(await page.text(), /Suggest next step/);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  const { cases } = await (await fetch(root + '/api/cases')).json();
  assert.deepEqual(cases.map(c => c.key), ['SUP-104', 'SUP-105', 'SUP-106', 'SUP-107', 'SUP-108', 'SUP-110', 'SUP-112']);
  const verified = cases.find(c => c.id === 'verified');
  assert.match(verified.log.text, /connector_version=2\.4\.1/);
  assert.match(verified.log.filename, /verified\.log/);
  assert.ok(cases.every(c => !Object.hasOwn(c, 'articles')));
  assert.doesNotMatch(cases.find(c => c.id === 'missing').log.text, /connector_version=/);
  const reply = await suggest(root, 'verified');
  assert.equal(reply.status, 503);
  assert.match((await reply.json()).error, /OPENAI_API_KEY/);
});

test('returns the recommended steps, explanation, and selected sources', async t => {
  const items = ['Run the 2.4 connection status check.', 'After recovery, compare the dashboard timestamp with the successful run.'];
  const root = await start(t, { generateNote: async () => ({ blocks: [
    { type: 'heading', text: 'Investigate the source connection', items: [], source_id: null },
    { type: 'ordered_list', text: '', items, source_id: null },
    { type: 'source', text: 'Connector 2.4 guide', items: [], source_id: 'kb-24' },
    { type: 'link', text: 'Open related ticket', items: [], source_id: 'HIST-201' }
  ] }) });
  const out = await (await suggest(root, 'verified')).json();
  assert.deepEqual(Object.keys(out), ['blocks']);
  assert.deepEqual(out.blocks.slice(0, 2), [
    { type: 'heading', text: 'Investigate the source connection' }, { type: 'ordered_list', items }
  ]);
  assert.match(out.blocks[2].sourceText, /How to troubleshoot/);
  assert.equal(out.blocks[3].href, '/tickets/HIST-201');
});

test('the API returns agent steps with no article or with missing or conflicting versions', async t => {
  const text = 'Inspect the installed connector record and record the source connection error.';
  const root = await start(t, { generateNote: async () => ({ blocks: [
    { type: 'paragraph', text, items: [], source_id: null },
    { type: 'link', text: 'Review the failed-run log', items: [], source_id: 'log' }
  ] }) });
  for (const id of ['no_article', 'missing', 'conflict']) {
    const out = await (await suggest(root, id)).json();
    assert.deepEqual(out.blocks, [
      { type: 'paragraph', text }, { type: 'link', text: 'Review the failed-run log', href: '#log' }
    ]);
  }
});

test('serves ticket details and recorded resolution notes by ticket ID', async t => {
  const root = await start(t);
  const resolved = await fetch(root + '/tickets/HIST-201');
  assert.equal(resolved.status, 200);
  assert.match(resolved.headers.get('content-type'), /text\/html/);
  assert.match(await resolved.text(), /Resolution notes[\s\S]*The technician inspected the connector event log/);

  const withoutNotes = await fetch(root + '/tickets/HIST-202');
  assert.match(await withoutNotes.text(), /No resolution notes were recorded/);

  const open = await fetch(root + '/tickets/HIST-205');
  const openPage = await open.text();
  assert.match(openPage, /In progress/);
  assert.doesNotMatch(openPage, /Resolution notes/);
  assert.equal((await fetch(root + '/tickets/HIST-999')).status, 404);
});

test('serves the help library and only exposes known articles as readable pages', async t => {
  const root = await start(t);
  const index = await fetch(root + '/help');
  assert.equal(index.status, 200);
  const library = await index.text();
  for (const id of ['kb-24', 'kb-24-timeout', 'kb-24-refresh', 'kb-restart']) {
    assert.ok(library.includes(`href="/help/${id}"`));
    const page = await fetch(root + '/help/' + id);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /<h2>How to troubleshoot<\/h2>\s*<ol><li>/);
  }
  assert.equal((await fetch(root + '/help/unknown')).status, 404);
  assert.equal((await fetch(root + '/help/support-agent-instructions.md')).status, 404);
});

test('rejects cross-origin and unknown cases and does not publish the environment', async t => {
  const root = await start(t);
  assert.equal((await suggest(root, 'verified', { origin: 'https://other.example' })).status, 403);
  assert.equal((await suggest(root, 'not-a-fixture')).status, 404);
  assert.equal((await fetch(root + '/.env')).status, 404);
  assert.equal((await fetch(root + '/support-agent-instructions.md')).status, 404);
});


test('an unavailable agent returns an error without scripted advice', async t => {
  const root = await start(t, { generateNote: async () => { throw new Error('network'); } });
  const response = await suggest(root, 'no_article');
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), { error: 'The agent could not return a recommendation. Try again.' });
});
