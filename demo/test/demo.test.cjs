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
  const verified = cases.find(c => c.id === 'verified');
  assert.match(verified.log.text, /connector_version=2\.4\.1/);
  assert.match(verified.log.filename, /verified\.log/);
  assert.match(verified.articles.find(a => a.id === 'kb-24').text, /How to troubleshoot/);
  assert.doesNotMatch(cases.find(c => c.id === 'missing').log.text, /connector_version=/);
  assert.equal(apiConfigured, false);
  const out = await (await suggest(root, 'verified')).json();
  assert.equal(out.ticketKey, 'SUP-104');
  assert.equal(out.status, 'recommend');
  assert.match(out.mode, /Rules only/);
  assert.equal(out.toolUsed, undefined);
  assert.deepEqual(out.relatedTickets.map(t => t.id).sort(), ['HIST-201', 'HIST-202']);
  assert.ok(!out.relatedReviewed);
});

test('returns the generated explanation and real adapter tool marker with a valid result', async t => {
  const root = await start(t, { generateNote: async evidence => ({
    rationale: 'Version 2.4.1 matches the help article.',
    evidence_ids: evidence.map(source => source.id),
    toolUsed: 'get_approved_help_article',
    related_tickets: [{ id: 'HIST-201', why: 'Both failed before connecting to the source.' }]
  }) });
  const out = await (await suggest(root, 'verified')).json();
  assert.equal(out.toolUsed, 'get_approved_help_article');
  assert.equal(out.mode, 'Agents SDK · live explanation');
  assert.match(out.modelRationale, /2\.4\.1/);
  assert.match(out.nextStep, /check the connection status/);
  assert.deepEqual(out.evidence.map(e => e.id), ['ticket', 'log', 'kb-24']);
  assert.equal(out.relatedReviewed, true);
  assert.deepEqual(out.relatedTickets.map(t => t.id), ['HIST-201']);
  assert.match(out.relatedTickets[0].why, /before connecting/);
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
    if (status === 'manual') {
      assert.equal(out.nextStep, 'Route this ticket to manual support review.');
    } else {
      assert.equal(out.nextStep, 'Can you confirm the installed connector version?');
      assert.deepEqual(out.relatedTickets, []);
    }
    assert.equal(typeof out.detail, 'string');
    const search = out.evidence.find(e => e.id === 'help-search');
    if (id === 'no_article') {
      assert.match(out.detail, /No approved help article covers connector version 2\.5\.0/);
      assert.match(search.text, /2\.4\.x.*None covers 2\.5\.0/);
      assert.deepEqual(out.relatedTickets.map(t => t.id), ['HIST-203']);
      assert.ok(!out.relatedReviewed);
      assert.ok(!out.evidence.some(e => e.kind === 'Mock help article'));
    } else if (id === 'empty_kb') {
      assert.match(out.detail, /returned no articles/);
      assert.equal(search.text, 'No articles were returned.');
    } else {
      assert.equal(search, undefined);
    }
  }
  assert.equal(calls, 0);
});

test('rejects cross-origin and unknown cases and does not publish the environment', async t => {
  const root = await start(t);
  assert.equal((await suggest(root, 'verified', { origin: 'https://other.example' })).status, 403);
  assert.equal((await suggest(root, 'not-a-fixture')).status, 404);
  assert.equal((await fetch(root + '/.env')).status, 404);
  assert.equal((await fetch(root + '/support-agent-instructions.md')).status, 404);
});
