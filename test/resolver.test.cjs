const test = require('node:test');
const assert = require('node:assert/strict');
const { createSuggest } = require('../src/resolver.cjs');
const { marker, attemptedLine } = require('../src/fixtures.cjs');

const context = { extension: { issue: { id: '10003', key: 'DEMO-1' } } };
const env = { DEMO_VERIFIED_ISSUE: 'DEMO-1', DEMO_MISSING_ISSUE: 'DEMO-2', OPENAI_API_KEY: 'fake-key' };
const ticket = { key: 'DEMO-1', fields: { description: marker + '\n' + attemptedLine } };

test('resolver reads the current Jira context and returns an evidence-linked result', async () => {
  const handler = createSuggest({
    env,
    readIssue: async id => {
      assert.equal(id, '10003');
      return { ok: true, json: async () => ticket };
    },
    fetch: async (url, init) => {
      assert.match(url, /\/v1\/responses$/);
      assert.ok(!init.body.includes('DEMO-1'));
      return { ok: true, json: async () => ({
        status: 'completed', output: [{ type: 'message', content: [{
          type: 'output_text', text: JSON.stringify({ rationale: 'The log version matches the article.', evidence_ids: ['ticket', 'log', 'kb-24'] })
        }] }]
      }) };
    }
  });
  const out = await handler({ context, payload: { issueId: '99999' } });
  assert.equal(out.issueKey, 'DEMO-1');
  assert.equal(out.status, 'recommend');
  assert.ok(out.modelRationale);
});

test('Jira permission failure stops before an OpenAI call', async () => {
  let calls = 0;
  const handler = createSuggest({
    env, readIssue: async () => ({ ok: false, status: 403 }),
    fetch: async () => { calls++; }
  });
  const out = await handler({ context });
  assert.equal(out.status, 'error');
  assert.match(out.detail, /403/);
  assert.equal(calls, 0);
});

test('non-demo issue stops before any Jira or OpenAI call', async () => {
  let calls = 0;
  const handler = createSuggest({ env, readIssue: async () => { calls++; }, fetch: async () => { calls++; } });
  const out = await handler({ context: { extension: { issue: { id: '10000', key: 'OTHER-1' } } } });
  assert.equal(out.status, 'setup');
  assert.equal(calls, 0);
});

test('configured no-article Jira ticket returns manual review and never calls the model', async () => {
  let calls = 0;
  const handler = createSuggest({
    env: { ...env, DEMO_EDGE_ISSUES: '{"DEMO-3":"no_article"}' },
    readIssue: async id => {
      assert.equal(id, '10005');
      return { ok: true, json: async () => ({ ...ticket, key: 'DEMO-3' }) };
    },
    fetch: async () => { calls++; }
  });
  const out = await handler({ context: { extension: { issue: { id: '10005', key: 'DEMO-3' } } } });
  assert.equal(out.status, 'manual');
  assert.equal(out.reason, 'no_article');
  assert.equal(out.action, undefined);
  assert.equal(calls, 0);
});
