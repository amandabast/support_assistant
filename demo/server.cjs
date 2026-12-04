const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { cases, workflowInput } = require('./cases.cjs');
const { runWorkflow } = require('../src/workflow.cjs');
const { readArticle } = require('./fixtures/source-files.cjs');
const { defaultModel } = require('../src/openai.cjs');

const staticFiles = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/styles.css': ['styles.css', 'text/css']
};
const staticHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'Cache-Control': 'no-store'
};
const caseById = new Map(cases.map(c => [c.id, c]));

function send(res, status, type, body) {
  res.writeHead(status, { ...staticHeaders, 'Content-Type': type + '; charset=utf-8' });
  res.end(body);
}

function json(res, status, data) {
  send(res, status, 'application/json', JSON.stringify(data));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4096) throw new RangeError('Request too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Keep the UI guidance deterministic and local to this demo. A manual
// review is a technician handoff, not an automatically executed action.
function presentPlan(plan, c) {
  const evidence = plan.evidence?.map(e => {
    if (e.kind === 'Jira ticket') return { ...e, kind: 'Mock ticket' };
    if (e.id === 'log') {
      const excerpt = e.text.split('\n').find(line => line.startsWith('message='))?.slice(8);
      const version = e.version ? 'Connector version ' + e.version + '.' : 'Connector version not recorded.';
      return { ...e, text: [excerpt, version].filter(Boolean).join(' ') };
    }
    return e;
  });
  const nextStep = plan.action || (plan.status === 'manual' ? 'Route this ticket to manual support review.' : null);
  let gap = plan.status === 'recommend' ? null : plan.detail;
  if (plan.reason === 'no_article') {
    const version = c.log.version;
    gap = c.catalog.length
      ? `No approved help article covers connector version ${version}.`
      : `The help search returned no articles for connector version ${version}.`;
    const results = c.catalog.map(article => article.label + (article.versionLine ? '' : ' (general guidance)'));
    evidence.push({
      id: 'help-search',
      kind: 'Mock help search',
      label: 'Search results checked',
      text: results.length ? `Returned: ${results.join('; ')}. None covers ${version}.` : 'No articles were returned.'
    });
  }
  return { nextStep, gap, evidence };
}

function createDemoServer({ generateNote = null } = {}) {
  return createServer(async (req, res) => {
    const host = req.headers.host;
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host || '')) {
      return json(res, 400, { error: 'This demo is for localhost only.' });
    }
    if (req.headers.origin && req.headers.origin !== 'http://' + host) {
      return json(res, 403, { error: 'Cross-origin requests are not allowed.' });
    }
    if (req.method === 'GET' && Object.hasOwn(staticFiles, req.url)) {
      try {
        const [file, type] = staticFiles[req.url];
        return send(res, 200, type, readFileSync(join(__dirname, 'public', file)));
      } catch {
        return json(res, 500, { error: 'Demo page unavailable.' });
      }
    }
    if (req.method === 'GET' && req.url === '/api/cases') {
      return json(res, 200, {
        apiConfigured: !!generateNote,
        cases: cases.map(({ id, key, title, label, report, previousAttempts, log, additionalEvidence, catalog }) => ({
          id, key, title, label, report, previousAttempts, log, additionalEvidence,
          articles: catalog.map(({ id, label, versionLine }) => ({ id, label, versionLine, text: readArticle(id) }))
        }))
      });
    }
    if (req.method !== 'POST' || req.url !== '/api/suggest') return json(res, 404, { error: 'Not found.' });
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return json(res, 415, { error: 'Send JSON.' });
    if (Number(req.headers['content-length']) > 4096) return json(res, 413, { error: 'Request too large.' });

    let body;
    try {
      body = await readJson(req);
    } catch (error) {
      if (!res.destroyed) return json(res, error instanceof RangeError ? 413 : 400, { error: 'Invalid demo request.' });
      return;
    }
    const c = caseById.get(body?.caseId);
    if (!c) return json(res, 404, { error: 'Unknown demo ticket.' });
    try {
      let toolUsed;
      const plan = await runWorkflow(workflowInput(c), generateNote && (async evidence => {
        const note = await generateNote(evidence);
        toolUsed = note.toolUsed;
        return note;
      }));
      return json(res, 200, {
        ...plan, ticketKey: c.key,
        ...presentPlan(plan, c),
        ...(plan.modelRationale && toolUsed ? { toolUsed } : {}),
        mode: plan.mode === 'OpenAI rationale + verified rule' ? 'Agents SDK · live explanation' : plan.mode
      });
    } catch {
      return json(res, 500, { error: 'Could not finish the recommendation. Try again.' });
    }
  });
}

async function start(env = process.env) {
  let generateNote;
  if (env.OPENAI_API_KEY) {
    const { createAgentNote } = await import('./agent.mjs');
    generateNote = createAgentNote({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL || defaultModel });
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to a valid TCP port.');
  const server = createDemoServer({ generateNote });
  server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'Port already in use. Try PORT=3001.' : 'Could not start demo.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log('Open http://127.0.0.1:' + port);
    console.log(generateNote ? 'OpenAI project key configured. Verify a live result in the sidebar.' : 'Rules-only rehearsal. Set OPENAI_API_KEY in demo/.env for the live agent.');
  });
  return server;
}

if (require.main === module) start().catch(e => {
  console.error(e.code === 'ERR_MODULE_NOT_FOUND' ? 'Install the demo dependencies with npm ci --prefix demo.' : e.message);
  process.exitCode = 1;
});
module.exports = { createDemoServer, start };
