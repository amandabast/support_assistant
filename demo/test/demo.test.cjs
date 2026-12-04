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
  const { cases } = await (await fetch(root + '/api/cases')).json();
  assert.equal(cases.length, 9);
  const verified = cases.find(c => c.id === 'verified');
  assert.match(verified.log.text, /connector_version=2\.4\.1/);
  assert.match(verified.log.filename, /verified\.log/);
  assert.ok(cases.every(c => !Object.hasOwn(c, 'articles')));
  assert.doesNotMatch(cases.find(c => c.id === 'missing').log.text, /connector_version=/);
  const out = await (await suggest(root, 'verified')).json();
  assert.deepEqual(out.evidence.map(source => source.kind), ['Ticket', 'Failed-run log']);
  assert.equal(out.status, 'manual');
  assert.equal(out.eligibleArticles, undefined);
  assert.match(out.mode, /Rules only/);
  assert.deepEqual(out.relatedTickets.map(t => t.id).sort(), ['HIST-201', 'HIST-207']);
  assert.ok(!out.relatedReviewed);
  assert.equal(out.candidateTickets.length, 8);
  assert.ok(out.candidateTickets.some(ticket => ticket.id === 'HIST-211'));
});

test('returns the recommended steps, explanation, and selected sources', async t => {
  const root = await start(t, { generateNote: async evidence => ({
    article_id: 'kb-24',
    steps: ['Open the affected connector and run its 2.4 connection status check.', 'After recovery, compare the dashboard timestamp with the successful run.'],
    rationale: 'The source connection never opened, which matches this article.',
    evidence_ids: [...evidence.map(source => source.id), 'kb-24'],
    related_tickets: [{ id: 'HIST-201', why: 'Both failed before connecting to the source.' }]
  }) });
  const out = await (await suggest(root, 'verified')).json();
  assert.equal(out.label, 'Recommended steps');
  assert.match(out.detail, /source connection never opened/);
  assert.equal(out.nextStep, undefined);
  assert.equal(out.explanation, undefined);
  assert.deepEqual(out.steps, ['Open the affected connector and run its 2.4 connection status check.', 'After recovery, compare the dashboard timestamp with the successful run.']);
  assert.deepEqual(out.evidence.map(e => e.id), ['ticket', 'log', 'kb-24']);
  assert.match(out.evidence[2].articleText, /How to troubleshoot/);
  assert.equal(out.eligibleArticles, undefined);
  assert.equal(out.relatedReviewed, true);
  assert.deepEqual(out.relatedTickets.map(t => t.id), ['HIST-201']);
  assert.match(out.relatedTickets[0].why, /before connecting/);
});

test('no article or history, missing version, and conflicting version skip the model and preserve their distinct results', async t => {
  let calls = 0;
  const root = await start(t, { generateNote: async () => { calls++; } });
  for (const [id, status, label] of [
    ['no_article_no_history', 'manual', 'No applicable help article found'],
    ['missing', 'clarify', 'Version not verified'],
    ['conflict', 'clarify', 'Version not verified']
  ]) {
    const out = await (await suggest(root, id)).json();
    assert.equal(out.status, status);
    assert.equal(out.label, label);
    if (status === 'manual') {
      assert.equal(out.nextStep, 'Route this ticket to manual support review.');
    } else {
      assert.equal(out.nextStep, 'Can you confirm the installed connector version?');
      assert.deepEqual(out.relatedTickets, []);
    }
    assert.equal(typeof out.detail, 'string');
    const search = out.evidence.find(e => e.id === 'help-search');
    if (id === 'no_article_no_history') {
      assert.match(out.detail, /No approved help article covers connector version 2\.6\.0/);
      assert.match(search.text, /other versions or general guidance/);
      assert.doesNotMatch(search.text, /Restart the sync|Check the connection/);
      assert.deepEqual(out.relatedTickets, []);
      assert.equal(out.historicalLead, undefined);
    } else {
      assert.equal(search, undefined);
    }
  }
  assert.equal(calls, 0);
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

test('rejects cross-origin and unknown cases and does not publish the environment', async t => {
  const root = await start(t);
  assert.equal((await suggest(root, 'verified', { origin: 'https://other.example' })).status, 403);
  assert.equal((await suggest(root, 'not-a-fixture')).status, 404);
  assert.equal((await fetch(root + '/.env')).status, 404);
  assert.equal((await fetch(root + '/support-agent-instructions.md')).status, 404);
});


test('no-article cases can show a labeled historical check and its source without a key', async t => {
  const root = await start(t);
  for (const [id, ticketId, check] of [
    ['no_article', 'HIST-203', /reported an outage/],
    ['empty_kb', 'HIST-201', /event log/]
  ]) {
    const out = await (await suggest(root, id)).json();
    assert.equal(out.status, 'manual');
    assert.match(out.mode, /Rules only/);
    assert.equal(out.historicalLead.ticketId, ticketId);
    assert.match(out.historicalLead.check, check);
    assert.equal(out.nextStep, 'Review the prior resolution before choosing a fix.');
    assert.ok(!out.evidence.some(e => e.kind === 'Help article'));
    assert.ok(!out.relatedReviewed);
    assert.equal(out.relatedTickets[0].id, ticketId);
  }
});
