const test = require('node:test');
const assert = require('node:assert/strict');
const { marker, attemptedLine, articles } = require('../src/fixtures.cjs');
const { descriptionText, readDemoContext, makePlan, runWorkflow } = require('../src/workflow.cjs');
const { makeOpenAINote } = require('../src/openai.cjs');
const { supportAgentInstructions } = require('../src/support-agent.cjs');
const description = [marker, 'The overnight sync failed.', 'The sales dashboard is out of date.', attemptedLine].join('\n');
const input = { description, scenario: 'verified' };
const apiNote = { rationale: 'The failed run is on version 2.4.1 and the 2.4 guide applies. Restart was already tried.', evidence_ids: ['ticket', 'log', 'kb-24'] };

test('uses current issue ID and only the two configured keys', () => {
  const env = { DEMO_VERIFIED_ISSUE: 'DEMO-1', DEMO_MISSING_ISSUE: 'DEMO-2' };
  assert.deepEqual(readDemoContext({ issue: { id: '12345', key: 'DEMO-1' } }, env), { id: '12345', key: 'DEMO-1', scenario: 'verified' });
  assert.equal(readDemoContext({ issue: { id: '12346', key: 'DEMO-2' } }, env).scenario, 'missing');
  assert.equal(readDemoContext({ issue: { id: '12345', key: 'OTHER-1' } }, env), null);
  assert.equal(readDemoContext({ issue: { id: 'wrong', key: 'DEMO-1' } }, env), null);
  assert.equal(readDemoContext({ issue: { id: '12345', key: 'DEMO-1' } }, {}), null);
  assert.equal(readDemoContext({ issue: { id: '12345', key: 'DEMO-1' } }, { ...env, DEMO_MISSING_ISSUE: 'DEMO-1' }), null);
});

test('handles Jira ADF and requires the synthetic marker and failed restart', () => {
  const adf = { type: 'doc', content: description.split('\n').map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) };
  assert.ok(descriptionText(adf).includes(marker));
  assert.equal(makePlan({ ...input, description: adf }).status, 'recommend');
  assert.equal(makePlan({ ...input, description: 'unrelated ticket' }).status, 'setup');
  assert.equal(makePlan({ ...input, description: marker }).status, 'setup');
});

test('selects the compatible action and excludes restart', () => {
  const plan = makePlan(input);
  assert.equal(plan.status, 'recommend');
  assert.match(plan.action, /check the connection/);
  assert.deepEqual(plan.evidence.map(x => x.id), ['ticket', 'log', 'kb-24']);
});

test('missing version produces a question and skips OpenAI', async () => {
  let called = false;
  const out = await runWorkflow({ ...input, scenario: 'missing' }, async () => { called = true; return apiNote; });
  assert.equal(called, false);
  assert.equal(out.status, 'clarify');
  assert.equal(out.action, 'Can you confirm the installed connector version?');
  assert.ok(!out.evidence.some(x => x.kind === 'Mock help article'));
});

test('incompatible or ambiguous articles trigger manual review', async () => {
  let called = false;
  for (const catalog of [[articles[0]], [...articles, { ...articles[1], id: 'other-match' }]]) {
    const result = await runWorkflow({ ...input, catalog }, async () => { called = true; return apiNote; });
    assert.equal(result.status, 'manual');
  }
  assert.equal(called, false);
});

test('valid model note is shown without changing the rule-selected action', async () => {
  const result = await runWorkflow(input, async () => apiNote);
  assert.match(result.mode, /^OpenAI/);
  assert.equal(result.modelRationale, apiNote.rationale);
  assert.equal(result.action, makePlan(input).action);
});

test('unsupported citation, duplicate IDs, no key and API failure all fall back', async () => {
  for (const generator of [
    undefined,
    async () => ({ ...apiNote, evidence_ids: ['ticket', 'log', 'made-up-doc'] }),
    async () => ({ ...apiNote, evidence_ids: ['ticket', 'log', 'log'] }),
    async () => { throw new Error('network'); }
  ]) {
    const result = await runWorkflow(input, generator);
    assert.match(result.mode, /^Rules only/);
    assert.equal(result.action, makePlan(input).action);
    assert.equal(result.modelRationale, undefined);
  }
});

test('Responses payload uses only synthetic fields and strict evidence IDs', async () => {
  const generator = makeOpenAINote({ key: 'mock-key', fetch: async (url, init) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(init.body);
    assert.equal(init.method, 'POST');
    assert.equal(body.store, false);
    assert.equal(body.instructions, supportAgentInstructions);
    assert.equal(body.text.format.strict, true);
    assert.deepEqual(body.text.format.schema.properties.evidence_ids.items.enum, apiNote.evidence_ids);
    assert.ok(!body.input.includes('UNRELATED REAL TEXT'));
    return { ok: true, json: async () => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(apiNote) }] }] }) };
  } });
  const result = await runWorkflow({ ...input, description: description + '\nUNRELATED REAL TEXT' }, generator);
  assert.match(result.mode, /^OpenAI/);
});

test('Responses refusal or incomplete response is not displayed as a model rationale', async () => {
  for (const data of [
    { status: 'incomplete' },
    { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'unavailable' }] }] }
  ]) {
    const generator = makeOpenAINote({ key: 'mock-key', fetch: async () => ({ ok: true, json: async () => data }) });
    assert.equal((await runWorkflow(input, generator)).mode, 'Rules only · AI note unavailable');
  }
});

test('optional demo mappings are bounded and cannot override the original Jira keys', () => {
  const extension = { issue: { id: '13456', key: 'DEMO-3' } };
  const env = { DEMO_VERIFIED_ISSUE: 'DEMO-1', DEMO_MISSING_ISSUE: 'DEMO-2' };
  const map = { 'DEMO-3': 'no_article', 'DEMO-1': 'empty_kb', 'DEMO-4': 'unrecognized' };
  const config = { ...env, DEMO_EDGE_ISSUES: JSON.stringify(map) };
  assert.equal(readDemoContext(extension, config).scenario, 'no_article');
  assert.equal(readDemoContext({ issue: { id: '13454', key: 'DEMO-1' } }, config).scenario, 'verified');
  assert.equal(readDemoContext({ issue: { id: '13457', key: 'DEMO-4' } }, config), null);
  assert.equal(readDemoContext(extension, { ...env, DEMO_EDGE_ISSUES: 'not JSON' }), null);
});

test('another patch release selects the same minor-version help article', async () => {
  let calls = 0;
  const result = await runWorkflow({ ...input, scenario: 'verified_patch' }, async evidence => {
    calls++;
    assert.match(evidence.find(x => x.id === 'log').text, /2\.4\.8/);
    return { ...apiNote, rationale: 'Version 2.4.8 is covered by the 2.4 article; the ticket records a restart.' };
  });
  assert.equal(calls, 1);
  assert.equal(result.status, 'recommend');
  assert.equal(result.evidence.at(-1).id, 'kb-24');
});

test('conflicting version sources trigger clarification and not a model call', async () => {
  let calls = 0;
  const result = await runWorkflow({ ...input, scenario: 'conflict' }, async () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.status, 'clarify');
  assert.match(result.detail, /disagree/);
  assert.equal(result.evidence.at(-1).id, 'deployment');
});

test('verified version with no matching article, and empty help results, both stop without a model call', async () => {
  for (const scenario of ['no_article', 'empty_kb']) {
    let calls = 0;
    const result = await runWorkflow({ ...input, scenario }, async () => { calls++; });
    assert.equal(calls, 0);
    assert.equal(result.status, 'manual');
    assert.equal(result.reason, 'no_article');
    assert.equal(result.label, 'No applicable help article found');
    assert.match(result.detail, scenario === 'no_article' ? /none of the mock articles/ : /returned no articles/);
    assert.ok(!result.action);
    assert.ok(result.evidence.every(e => e.kind !== 'Mock help article'));
  }
});

test('a matching article whose step was already tried is not recommended again', async () => {
  const { connectionAttemptedLine } = require('../src/fixtures.cjs');
  let calls = 0;
  const result = await runWorkflow({ description: description + '\n' + connectionAttemptedLine, scenario: 'already_tried' }, async () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.status, 'manual');
  assert.equal(result.reason, 'steps_tried');
  assert.equal(result.action, undefined);
  assert.match(result.evidence[0].text, /Connection status check already attempted/);
  assert.equal(makePlan({ ...input, scenario: 'already_tried' }).status, 'setup');
});
