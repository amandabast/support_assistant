const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadEnvFile } = require('node:process');
const { parseEnv } = require('node:util');
const { cases, workflowInput } = require('./cases.cjs');
const { tickets } = require('./fixtures/completed-tickets.json');
const { runWorkflow } = require('./workflow.cjs');
const { readArticle } = require('./fixtures/source-files.cjs');
const defaultModel = 'gpt-4.1-mini-2025-04-14';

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
const ticketById = new Map(tickets.map(ticket => [ticket.id, ticket]));
const htmlEntities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, character => htmlEntities[character]);
}

function ticketPage(ticket) {
  const { id, title, status, version, completedOn, summary, resolution } = ticket;
  const resolutionSection = status === 'Completed' ? `
    <section class="block">
      <h2>Resolution notes</h2>
      <p class="resolution-text">${escapeHtml(resolution || 'No resolution notes were recorded.')}</p>
    </section>` : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(id + ' · ' + title)}</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="appbar"><span class="brand">Support Desk</span></header>
  <main class="frame">
    <article class="panel" aria-labelledby="ticket-title">
      <header class="ticket-header">
        <div class="row"><span class="ticket-id">${escapeHtml(id)}</span><span class="pill">${escapeHtml(status)}</span></div>
        <h1 id="ticket-title">${escapeHtml(title)}</h1>
        <p>Connector version ${escapeHtml(version)}${completedOn ? ' · Completed ' + escapeHtml(completedOn) : ''}</p>
      </header>
      <section class="block">
        <h2>Summary</h2>
        <p>${escapeHtml(summary)}</p>
      </section>${resolutionSection}
    </article>
  </main>
</body>
</html>`;
}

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

function createDemoServer({ generateNote = null } = {}) {
  const caseList = {
    cases: cases.map(({ id, key, title, label, report, previousAttempts, log, additionalEvidence }) => ({
      id, key, title, label, report, previousAttempts, log, additionalEvidence
    }))
  };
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
      return json(res, 200, caseList);
    }
    const ticketRoute = req.method === 'GET' && /^\/tickets\/(HIST-\d+)$/.exec(req.url);
    if (ticketRoute) {
      const ticket = ticketById.get(ticketRoute[1]);
      return ticket
        ? send(res, 200, 'text/html', ticketPage(ticket))
        : send(res, 404, 'text/plain', 'Ticket not found.');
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
      const plan = await runWorkflow(workflowInput(c), generateNote);
      return json(res, 200, {
        ...plan,
        evidence: plan.evidence.map(({ id, kind, label, text, excerpt, versionLine }) => ({
          id, kind, label, text: excerpt ?? text,
          ...(versionLine ? { articleText: readArticle(id) } : {})
        }))
      });
    } catch {
      return json(res, 500, { error: 'Could not finish the recommendation. Try again.' });
    }
  });
}

function startupEnv() {
  try {
    loadEnvFile(join(__dirname, '.env'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (process.env.OPENAI_API_KEY) return process.env;
  try {
    const sharedEnv = parseEnv(readFileSync(join(__dirname, '..', '..', '.env'), 'utf8'));
    return { ...process.env, OPENAI_API_KEY: sharedEnv.OPENAI_API_KEY };
  } catch (error) {
    if (error.code === 'ENOENT') return process.env;
    throw error;
  }
}

async function start(env = startupEnv()) {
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
    console.log(generateNote ? 'OpenAI project key configured. Verify a live result in the sidebar.' : 'Rules-only rehearsal. Set OPENAI_API_KEY in the shared .env or demo/.env for the live agent.');
  });
  return server;
}

if (require.main === module) start().catch(e => {
  console.error(e.code === 'ERR_MODULE_NOT_FOUND' ? 'Install the demo dependencies with npm ci --prefix demo.' : e.message);
  process.exitCode = 1;
});
module.exports = { createDemoServer };
