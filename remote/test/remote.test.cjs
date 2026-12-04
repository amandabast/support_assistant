const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { readFileSync } = require('node:fs');
const { createDispatcher } = require('../a2a.cjs');
const { makeServer } = require('../server.cjs');
const { enable } = require('../../scripts/enable-remote.cjs');

const env = {
  DEMO_VERIFIED_ISSUE: 'DEMO-1',
  DEMO_MISSING_ISSUE: 'DEMO-2',
  DEMO_EDGE_ISSUES: '{"DEMO-3":"no_article"}'
};
const description = '[SYNTHETIC SUPPORT DEMO]\nThe overnight sync failed.\nRestart already attempted.';
const caller = { installation: 'install-a', principal: 'user-a' };

function send({ issueKey = 'DEMO-1', trigger = 'ISSUE_COMMENT_MENTION', msg = 'm-1', desc = description } = {}) {
  return {
    jsonrpc: '2.0', id: 'request-1', method: 'SendMessage',
    params: { message: { role: 'ROLE_USER', messageId: msg, parts: [
      { text: 'Please troubleshoot this issue. This freeform text is not forwarded.' },
      { data: {
        userAccountId: 'user-a', invocationType: trigger, issue: { id: '10001', fields: { key: issueKey, summary: 'Demo', description: desc } },
        comment: { id: '20001', body: 'This comment is not forwarded either.' }
      } }
    ] } }
  };
}

const taskRpc = (method, id) => ({ jsonrpc: '2.0', id: 2, method, params: { id } });
const resultText = task => task.status.message.parts[0].text;
const trace = { rationale: 'The failed run uses version 2.4.x and the issue records a failed restart.', evidence_ids: ['ticket', 'log', 'kb-24'] };

function harness(extra = {}) {
  const pending = [];
  const dispatch = createDispatcher({ env, defer: callback => pending.push(callback), ...extra });
  return { dispatch, flush: async () => { while (pending.length) await pending.shift()(); } };
}

for (const trigger of ['ISSUE_COMMENT_MENTION', 'ISSUE_ASSIGNMENT']) {
  test(trigger + ' receives a task, then a supported recommendation', async () => {
    let modelCalls = 0;
    const { dispatch, flush } = harness({ generator: async evidence => {
      modelCalls++;
      assert.deepEqual(evidence.map(e => e.id), trace.evidence_ids);
      assert.ok(!JSON.stringify(evidence).includes('freeform'));
      return trace;
    } });
    const first = dispatch(send({ trigger }), caller).result.task;
    assert.equal(first.status.state, 'TASK_STATE_WORKING');
    assert.ok(first.contextId);
    assert.equal(modelCalls, 0);
    const repeat = dispatch(send({ trigger }), caller).result.task;
    assert.equal(first.id, repeat.id);
    await flush();
    const polled = dispatch(taskRpc('GetTask', first.id), caller).result;
    assert.equal(polled.id, first.id);
    assert.equal(polled.contextId, first.contextId);
    assert.equal(polled.status.state, 'TASK_STATE_COMPLETED');
    assert.match(resultText(polled), /check the connection status/);
    assert.match(resultText(polled), /OpenAI rationale \+ verified rule/);
    assert.equal(modelCalls, 1);
  });
}

test('version missing, no article, non-demo and unsupported triggers never invoke the model', async () => {
  for (const [opts, expected] of [
    [{ issueKey: 'DEMO-2' }, /confirm the installed connector version/],
    [{ issueKey: 'DEMO-3' }, /No applicable help article found/],
    [{ issueKey: 'OTHER-1' }, /configured synthetic Jira issues/],
    [{ trigger: 'AUTOMATION' }, /configured synthetic Jira issues/],
    [{ desc: 'No marker.' }, /Use a synthetic demo ticket/]
  ]) {
    let modelCalls = 0;
    const { dispatch, flush } = harness({ generator: async () => { modelCalls++; } });
    const first = dispatch(send(opts), caller).result.task;
    await flush();
    const polled = dispatch(taskRpc('GetTask', first.id), caller).result;
    assert.match(resultText(polled), expected);
    assert.equal(modelCalls, 0);
  }
});

test('task lookup and cancel cannot cross installations or named principals', () => {
  const { dispatch } = harness();
  const first = dispatch(send(), caller).result.task;
  for (const other of [{ ...caller, installation: 'install-b' }, { ...caller, principal: 'user-b' }]) {
    assert.equal(dispatch(taskRpc('GetTask', first.id), other).error.code, -32001);
    assert.equal(dispatch(taskRpc('CancelTask', first.id), other).error.code, -32002);
  }
  assert.equal(dispatch(taskRpc('CancelTask', first.id), caller).result.status.state, 'TASK_STATE_CANCELED');
});

test('cancel stops a queued run and remains terminal', async () => {
  let calls = 0;
  const { dispatch, flush } = harness({ generator: async () => { calls++; return trace; } });
  const first = dispatch(send(), caller).result.task;
  assert.equal(dispatch(taskRpc('CancelTask', first.id), caller).result.status.state, 'TASK_STATE_CANCELED');
  await flush();
  assert.equal(dispatch(taskRpc('GetTask', first.id), caller).result.status.state, 'TASK_STATE_CANCELED');
  assert.equal(calls, 0);
});

test('unknown and expired tasks return documented A2A errors', async () => {
  let clock = 0;
  const { dispatch, flush } = harness({ now: () => clock, ttlMs: 500, maxTasks: 1 });
  const first = dispatch(send(), caller).result.task;
  assert.equal(dispatch(send({ msg: 'new' }), caller).error.code, -32603);
  clock = 500;
  await flush();
  const error = dispatch(taskRpc('GetTask', first.id), caller).error;
  assert.equal(error.code, -32001);
  assert.equal(error.data[0].reason, 'TASK_NOT_FOUND');
  assert.ok(dispatch(send({ msg: 'new' }), caller).result.task);
});

test('manifest opt-in preserves the sidebar and app registration', () => {
  const manifest = readFileSync(require('node:path').join(__dirname, '../../manifest.yml'), 'utf8') +
    '  id: ari:cloud:ecosystem::app/11111111-1111-4111-8111-111111111111\n';
  const next = enable(manifest, 'https://remote.example');
  assert.match(next, /rovo:agentConnector:/);
  assert.match(next, /jira:issueContext:/);
  assert.match(next, /version: "1\.0"/);
  assert.match(next, /path: \/a2a\/json-rpc/);
  assert.match(next, /11111111-1111-4111-8111-111111111111/);
  assert.equal(enable(next, 'https://remote.example'), next);
  assert.match(enable(next, 'https://new.example'), /baseUrl: "https:\/\/new.example"/);
  assert.throws(() => enable(manifest, 'http://remote.example'));
  assert.throws(() => enable(manifest, 'https://remote.example/unexpected'));
});

test('HTTP entry point accepts signed Forge JWTs and rejects wrong site, audience, endpoint and expiry', async t => {
  const { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } = await import('jose');
  const { makeVerifier } = await import('../auth.mjs');
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  const appId = 'ari:cloud:ecosystem::app/11111111-1111-4111-8111-111111111111';
  const cloudId = '22222222-2222-4222-8222-222222222222';
  const verify = makeVerifier({ appId, cloudId, keys: createLocalJWKSet({ keys: [{ ...jwk, kid: 'test-1', alg: 'RS256' }] }) });
  const server = makeServer({ verify, dispatch: createDispatcher({ env }) });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const root = 'http://127.0.0.1:' + server.address().port;
  const makeToken = async ({ site = cloudId, audience = appId, endpoint = 'support-a2a-endpoint', expiry = '1m', withContext = true } = {}) => new SignJWT({
    principal: 'user-a',
    app: { id: appId, module: { key: endpoint },
      installation: { id: 'install-a', contexts: [{ cloudId: site }] } },
    ...(withContext ? { context: { cloudId: site } } : {})
  }).setProtectedHeader({ alg: 'RS256', kid: 'test-1' }).setIssuer('forge/invocation-token').setAudience(audience)
    .setExpirationTime(expiry).sign(privateKey);
  const post = (token, body) => fetch(root + '/a2a/json-rpc', {
    method: 'POST', headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });

  assert.equal((await fetch(root + '/healthz')).status, 200);
  assert.equal((await post(null, send())).status, 401);
  for (const bad of [{ site: 'different' }, { audience: 'other' }, { endpoint: 'other' }, { expiry: 100 }]) {
    assert.equal((await post(await makeToken(bad), send())).status, 401);
  }
  const token = await makeToken({ withContext: false });
  const malformed = await post(token, '{');
  assert.equal((await malformed.json()).error.code, -32700);
  const working = await post(token, send());
  const { result: { task } } = await working.json();
  assert.equal(task.status.state, 'TASK_STATE_WORKING');
  const polled = await post(token, taskRpc('GetTask', task.id));
  const { result } = await polled.json();
  assert.equal(result.status.state, 'TASK_STATE_COMPLETED');
  assert.match(resultText(result), /Rules only/);
});
