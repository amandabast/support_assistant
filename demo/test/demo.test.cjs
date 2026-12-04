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
test('serves the page, lists the fixtures and labels keyless replies rules only', async t => {
  const root = await start(t);
  const page = await fetch(root);
  assert.match(await page.text(), /Suggest next step/);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  const { cases, apiConfigured } = await (await fetch(root + '/api/cases')).json();
  assert.equal(cases.length, 7);
  assert.equal(apiConfigured, false);
  const out = await (await suggest(root, 'verified')).json();
  assert.equal(out.ticketKey, 'SUP-104');
  assert.equal(out.status, 'recommend');
  assert.match(out.mode, /Rules only/);
  assert.equal(out.toolUsed, undefined);
});

test('returns the generated explanation and real adapter tool marker with a valid result', async t => {
  const root = await start(t, { generateNote: async evidence => ({
    rationale: 'Version 2.4.1 matches the help article.',
    evidence_ids: evidence.map(source => source.id),
    toolUsed: 'get_approved_help_article'
  }) });
  const out = await (await suggest(root, 'verified')).json();
  assert.equal(out.toolUsed, 'get_approved_help_article');
  assert.equal(out.mode, 'Agents SDK · live explanation');
  assert.match(out.modelRationale, /2\.4\.1/);
  assert.match(out.action, /check the connection status/);
});

test('no article, missing version, and repeated action skip the model and preserve their distinct results', async t => {
  let calls = 0;
  const root = await start(t, { generateNote: async () => { calls++; } });
  for (const [id, status, label] of [
    ['no_article', 'manual', 'No applicable help article found'],
    ['empty_kb', 'manual', 'No applicable help article found'],
    ['missing', 'clarify', 'Version not verified'],
    ['conflict', 'clarify', 'Version not verified'],
    ['already_tried', 'manual', 'Review the case manually']
  ]) {
    const out = await (await suggest(root, id)).json();
    assert.equal(out.status, status);
    assert.equal(out.label, label);
    assert.equal(out.toolUsed, undefined);
    if (status === 'manual') assert.equal(out.action, undefined);
  }
  assert.equal(calls, 0);
});

test('rejects cross-origin and unknown cases and does not publish the environment', async t => {
  const root = await start(t);
  assert.equal((await suggest(root, 'verified', { origin: 'https://other.example' })).status, 403);
  assert.equal((await suggest(root, 'not-a-fixture')).status, 404);
  assert.equal((await fetch(root + '/.env')).status, 404);
});
