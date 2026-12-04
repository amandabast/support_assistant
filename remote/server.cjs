const { createServer } = require('node:http');
const { createDispatcher, rpcError } = require('./a2a.cjs');
const { makeOpenAINote } = require('../src/openai.cjs');

const MAX_BODY = 128 * 1024;

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_BODY) throw new RangeError('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function makeServer({ verify, dispatch }) {
  return createServer(async (req, res) => {
    if (req.method === 'GET' && req.url === '/healthz') return json(res, 200, { ok: true });
    if (req.method !== 'POST' || req.url !== '/a2a/json-rpc') return json(res, 404, { error: 'Not found' });

    let caller;
    try {
      caller = await verify(req.headers.authorization);
    } catch {
      return json(res, 401, { error: 'Invalid Forge invocation token' });
    }

    let rpc;
    try {
      if (Number(req.headers['content-length']) > MAX_BODY) return json(res, 413, { error: 'Request too large' });
      rpc = await readBody(req);
    } catch (error) {
      if (res.destroyed) return;
      return error instanceof RangeError ? json(res, 413, { error: 'Request too large' })
        : json(res, 200, rpcError(null, -32700, 'Parse error'));
    }

    try {
      return json(res, 200, dispatch(rpc, caller));
    } catch {
      return json(res, 200, rpcError(rpc?.id ?? null, -32603, 'Internal error'));
    }
  });
}

async function start(env = process.env) {
  const { makeVerifier } = await import('./auth.mjs');
  const verify = makeVerifier({ appId: env.FORGE_APP_ID, cloudId: env.JIRA_CLOUD_ID });
  if (!env.DEMO_VERIFIED_ISSUE || !env.DEMO_MISSING_ISSUE ||
      env.DEMO_VERIFIED_ISSUE.trim().toUpperCase() === env.DEMO_MISSING_ISSUE.trim().toUpperCase()) {
    throw new Error('Set DEMO_VERIFIED_ISSUE and DEMO_MISSING_ISSUE to distinct Jira keys.');
  }
  const generator = env.OPENAI_API_KEY ? makeOpenAINote({
    fetch: globalThis.fetch, key: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || undefined
  }) : null;
  const server = makeServer({ verify, dispatch: createDispatcher({ env, generator }) });
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a valid TCP port.');
  server.listen(port, '0.0.0.0', () => console.log('Jira support remote listening on ' + port));
  return server;
}

if (require.main === module) start().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});

module.exports = { makeServer, start };
