const test = require('node:test');
const assert = require('node:assert/strict');
const { makePlan, runWorkflow } = require('../workflow.cjs');
const { cases, workflowInput } = require('../cases.cjs');
const { findCandidates } = require('../related-tickets.cjs');

const inputFor = id => workflowInput(cases.find(c => c.id === id));
const block = (type, text = '', source_id = null, items = []) => ({ type, text, source_id, items });

test('articles are filtered by log version and attempt notes go to the agent', () => {
  for (const id of ['verified', 'verified_patch', 'already_tried', 'conflict']) {
    const plan = makePlan(inputFor(id));
    assert.deepEqual(plan.articleCandidates.map(article => article.id), ['kb-24', 'kb-24-timeout', 'kb-24-refresh']);
  }
  const tried = makePlan(inputFor('already_tried'));
  assert.match(tried.evidence.find(source => source.id === 'attempts').text, /Ran the connector connection status check/);
  const conflict = makePlan(inputFor('conflict'));
  assert.match(conflict.evidence.find(source => source.id === 'deployment').text, /2\.5\.0/);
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

test('missing log version or no matching articles still sends ticket candidates', async () => {
  for (const id of ['missing', 'no_article']) {
    const text = 'Record the installed connector version from the deployment records.';
    const result = await runWorkflow(inputFor(id), async (evidence, tickets, articles) => {
      assert.deepEqual(evidence.map(source => source.id), ['ticket', 'log', 'attempts']);
      assert.ok(tickets.some(ticket => ticket.id === 'HIST-203'));
      assert.deepEqual(articles, []);
      return { blocks: [block('paragraph', text), block('link', 'Failed-run log', 'log')] };
    });
    assert.deepEqual(result.blocks, [
      { type: 'paragraph', text },
      { type: 'link', text: 'Failed-run log', href: '#log', newTab: undefined }
    ]);
  }
});

test('links and resolution notes are resolved from retrieved tickets', async () => {
  const result = await runWorkflow(inputFor('no_article'), async (evidence, tickets) => {
    assert.ok(tickets.some(ticket => ticket.id === 'HIST-203'));
    return { blocks: [
      block('paragraph', 'Check the source status at the failed run time.'),
      block('link', 'Open HIST-203', 'HIST-203'),
      block('source', 'Resolution notes from HIST-203', 'HIST-203')
    ] };
  });
  assert.deepEqual(result.blocks[1], { type: 'link', text: 'Open HIST-203', href: '/tickets/HIST-203', newTab: true });
  assert.match(result.blocks[2].sourceText, /source outage/);
});

test('every retrieved ticket ID in recommendation text gets its own inline link', async () => {
  const step = 'Compare HIST-201 with HIST-207. HIST-201 is a separate case from HIST-2010.';
  const result = await runWorkflow(inputFor('verified'), async () => ({ blocks: [
    block('ordered_list', '', null, [step]),
    block('paragraph', 'Review HIST-207 for context.'),
    block('source', 'Notes from HIST-201', 'HIST-201')
  ] }));
  const first = { text: 'HIST-201', href: '/tickets/HIST-201', newTab: true };
  const second = { text: 'HIST-207', href: '/tickets/HIST-207', newTab: true };
  assert.deepEqual(result.blocks[0], { type: 'ordered_list', items: [step], inlineLinks: [first, second] });
  assert.deepEqual(result.blocks[1].inlineLinks, [second]);
  assert.deepEqual(result.blocks[2].inlineLinks, [first]);
});

test('ticket retrieval uses date and keyword overlap across versions and statuses', async () => {
  await runWorkflow(inputFor('verified'), async (evidence, tickets) => {
    assert.deepEqual(tickets.map(ticket => ticket.id), [
      'HIST-201', 'HIST-202', 'HIST-203', 'HIST-205', 'HIST-207', 'HIST-208', 'HIST-209',
      'HIST-210', 'HIST-211', 'HIST-212', 'HIST-213', 'HIST-214', 'HIST-215'
    ]);
    return { blocks: [block('paragraph', 'Record the connection error.'), block('link', 'Failed-run log', 'log')] };
  });
});

test('ticket retrieval counts only distinct whole failure words, ignoring case', () => {
  const candidatesFor = text => findCandidates({ ticket: { text }, log: { excerpt: '' } });
  assert.deepEqual(candidatesFor('The connection and connection failed when the sources restarted.'), []);
  assert.ok(candidatesFor('SOURCE CONNECTION').some(ticket => ticket.id === 'HIST-203'));
});

test('the renderer resolves the sources the agent chooses without capping the selection', async () => {
  const result = await runWorkflow(inputFor('already_tried'), async () => ({ blocks: [
    block('paragraph', 'Compare the diagnostics described in the sources.'),
    block('source', 'Connection guide', 'kb-24'),
    block('source', 'Processing guide', 'kb-24-timeout'),
    ...['HIST-201', 'HIST-203', 'HIST-207'].map(id => block('link', id, id))
  ] }));
  assert.equal(result.blocks.length, 8);
  assert.deepEqual(result.blocks.slice(6).map(block => block.href), ['/help/kb-24', '/help/kb-24-timeout']);
});

test('rejects unsupported references, ineligible sources and invalid blocks', async () => {
  const advice = block('paragraph', 'Record the connector error.');
  for (const [id, blocks] of [
    ['verified', []],
    ['verified', [advice]],
    ['verified', [block('source', 'Failed-run log', 'log')]],
    ['verified', [advice, block('link', 'Outside retrieval window', 'HIST-216')]],
    ['verified', [advice, block('link', 'Insufficient keyword overlap', 'HIST-206')]],
    ['verified', [advice, block('link', 'Unknown destination', 'https://example.com')]],
    ['verified', [advice, block('source', 'Ineligible article', 'kb-restart')]],
    ['missing', [advice, block('source', 'Unverified version', 'kb-24')]],
    ['verified', [block('ordered_list', '', null, [' ']), block('link', 'Log', 'log')]]
  ]) {
    await assert.rejects(runWorkflow(inputFor(id), async () => ({ blocks })), /valid sourced recommendation/);
  }
});

test('the ticket endpoint supplies inline and standalone links to the selected KB page', async t => {
  const { createDemoServer } = require('../server.cjs');
  const { once } = require('node:events');
  const title = 'Check where row processing timed out (2.4.x)';
  const paragraph = `Use “${title}” to review the timeout.`;
  const steps = [`Follow ${title} to compare row counts.`, 'Record the last successful stage.'];
  const server = createDemoServer({ generateNote: async () => ({ blocks: [
    block('paragraph', paragraph),
    block('ordered_list', '', null, steps),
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
  const link = { text: title, href: '/help/kb-24-timeout', newTab: true };
  assert.deepEqual(blocks, [
    { type: 'paragraph', text: paragraph, inlineLinks: [link] },
    { type: 'ordered_list', items: steps, inlineLinks: [link] },
    { type: 'link', ...link }
  ]);
  const article = await fetch(origin + blocks[1].inlineLinks[0].href);
  assert.equal(article.status, 200);
  assert.ok((await article.text()).includes(title));
});
