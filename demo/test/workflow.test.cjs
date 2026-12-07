const test = require('node:test');
const assert = require('node:assert/strict');
const { makePlan, runWorkflow } = require('../workflow.cjs');
const { cases, workflowInput } = require('../cases.cjs');

const inputFor = id => workflowInput(cases.find(c => c.id === id));
const block = (type, text = '', source_id = null, items = []) => ({ type, text, source_id, items });

test('only compatible articles whose steps were not tried reach the agent', () => {
  for (const id of ['verified', 'verified_patch']) {
    const plan = makePlan(inputFor(id));
    assert.equal(plan.versionVerified, true);
    assert.deepEqual(plan.articleCandidates.map(article => article.id), ['kb-24', 'kb-24-timeout', 'kb-24-refresh']);
  }
  const tried = makePlan(inputFor('already_tried'));
  assert.deepEqual(tried.articleCandidates.map(article => article.id), ['kb-24-timeout', 'kb-24-refresh']);
});

test('preserves the agent order and copy, resolving only the cited source', async () => {
  const items = ['Check the connector connection status.', 'Record the result.'];
  const result = await runWorkflow(inputFor('verified'), async () => ({ blocks: [
    block('paragraph', 'The failure happened before processing.', 'log'),
    block('heading', 'Check the failed connection'),
    block('ordered_list', '', null, items),
    block('source', 'Connector 2.4 guide', 'kb-24')
  ] }));
  assert.deepEqual(result.blocks.slice(0, 3), [
    { type: 'paragraph', text: 'The failure happened before processing.' },
    { type: 'heading', text: 'Check the failed connection' },
    { type: 'ordered_list', items }
  ]);
  assert.equal(result.blocks[3].text, 'Connector 2.4 guide');
  assert.match(result.blocks[3].sourceText, /How to troubleshoot/);
  assert.deepEqual(result.blocks[4], { type: 'link', text: 'Check the connection (2.4.x)', href: '/help/kb-24', newTab: true });
});

test('cases without an eligible article still receive agent-written guidance', async () => {
  for (const [id, versionVerified, evidenceIds] of [
    ['missing', false, ['ticket', 'log']],
    ['conflict', false, ['ticket', 'log', 'deployment']],
    ['no_article_no_history', true, ['ticket', 'log']]
  ]) {
    const text = versionVerified ? 'Record the failed connection event and its timestamp.' :
      'Record the installed connector version from the deployment records.';
    const result = await runWorkflow(inputFor(id), async (evidence, tickets, articles, verified) => {
      assert.deepEqual(evidence.map(source => source.id), evidenceIds);
      assert.deepEqual(tickets, []);
      assert.deepEqual(articles, []);
      assert.equal(verified, versionVerified);
      return { blocks: [block('paragraph', text), block('link', 'Failed-run log', 'log')] };
    });
    assert.deepEqual(result.blocks, [
      { type: 'paragraph', text },
      { type: 'link', text: 'Failed-run log', href: '#log', newTab: undefined }
    ]);
  }
});

test('links and resolution notes are resolved from the related ticket shortlist', async () => {
  const result = await runWorkflow(inputFor('no_article'), async (evidence, tickets) => {
    assert.deepEqual(tickets.map(ticket => ticket.id), ['HIST-203', 'HIST-214', 'HIST-213']);
    return { blocks: [
      block('paragraph', 'Check the source status at the failed run time.'),
      block('link', 'Open HIST-203', 'HIST-203'),
      block('source', 'Resolution notes from HIST-203', 'HIST-203')
    ] };
  });
  assert.deepEqual(result.blocks[1], { type: 'link', text: 'Open HIST-203', href: '/tickets/HIST-203', newTab: true });
  assert.match(result.blocks[2].sourceText, /source outage/);
});

test('retains the related ticket search filters and shortlist limit', async () => {
  await runWorkflow(inputFor('verified'), async (evidence, tickets) => {
    assert.deepEqual(tickets.map(ticket => ticket.id).sort(), [
      'HIST-201', 'HIST-202', 'HIST-207', 'HIST-208', 'HIST-209', 'HIST-210', 'HIST-211', 'HIST-212'
    ]);
    return { blocks: [block('paragraph', 'Record the connection error.'), block('link', 'Failed-run log', 'log')] };
  });
});

test('rejects unsupported references, ineligible sources and empty guidance', async () => {
  const advice = block('paragraph', 'Record the connector error.');
  for (const [id, blocks] of [
    ['verified', []],
    ['verified', [advice]],
    ['verified', [block('source', 'Source only', 'log')]],
    ['verified', [advice, block('link', 'Outside shortlist', 'HIST-203')]],
    ['verified', [advice, block('link', 'Unknown destination', 'https://example.com')]],
    ['verified', [advice, block('source', 'Ineligible article', 'kb-restart')]],
    ['missing', [advice, block('source', 'Unverified version', 'kb-24')]],
    ['already_tried', [advice, block('source', 'Already tried', 'kb-24')]],
    ['verified', [advice, block('source', 'One article', 'kb-24'), block('source', 'Another article', 'kb-24-timeout')]],
    ['verified', [block('ordered_list', '', null, [' ']), block('link', 'Log', 'log')]]
  ]) {
    await assert.rejects(runWorkflow(inputFor(id), async () => ({ blocks })), /valid sourced recommendation/);
  }
});

test('the recommendation links to the selected KB page from the ticket endpoint', async t => {
  const { createDemoServer } = require('../server.cjs');
  const { once } = require('node:events');
  const server = createDemoServer({ generateNote: async () => ({ blocks: [
    block('paragraph', 'Check where row processing timed out.'),
    block('link', 'Model-provided label', 'kb-24-timeout')
  ] }) });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const result = await fetch(origin + '/api/suggest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caseId: 'processing_timeout' })
  });
  assert.equal(result.status, 200);
  const { blocks } = await result.json();
  const title = 'Check where row processing timed out (2.4.x)';
  assert.deepEqual(blocks.filter(b => b.type === 'link'), [
    { type: 'link', text: title, href: '/help/kb-24-timeout', newTab: true }
  ]);
  const article = await fetch(origin + blocks[1].href);
  assert.equal(article.status, 200);
  assert.ok((await article.text()).includes(title));
});
