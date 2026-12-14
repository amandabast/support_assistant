const { createServer } = require('node:http');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { loadEnvFile } = require('node:process');
const { parseEnv } = require('node:util');
const { cases, workflowInput } = require('./cases.cjs');
const { tickets } = require('./fixtures/completed-tickets.json');
const { articles, readArticle } = require('./fixtures/source-files.cjs');
const { runWorkflow } = require('./workflow.cjs');
const defaultModel = 'gpt-6-luna';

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

function supportPage(title, content, frameClass = 'frame') {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <link rel="stylesheet" href="/styles.css">
</head>
<body>
  <header class="appbar"><span class="brand">Support Desk</span></header>
  <main class="${frameClass}">${content}</main>
</body>
</html>`;
}

function ticketPage(ticket) {
  const { id, title, status, version, completedOn, summary, resolution } = ticket;
  const resolutionSection = status === 'Completed' ? `
    <section class="block">
      <h2>Resolution notes</h2>
      <p class="resolution-text">${escapeHtml(resolution || 'No resolution notes were recorded.')}</p>
    </section>` : '';
  return supportPage(id + ' · ' + title, `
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
    </article>`);
}

function guideText(text) {
  return escapeHtml(text).replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

function guideBody(markdown) {
  // These fixtures use headings, paragraphs, lists, and inline code.
  return markdown.replace(/^# [^\r\n]+\r?\n+/, '').split(/\r?\n\s*\r?\n/).map(block => {
    if (block.startsWith('## ')) return `<h2>${guideText(block.slice(3))}</h2>`;
    const lines = block.split(/\r?\n/);
    const marker = /^(?:\d+\.|-) /;
    if (lines.every(line => marker.test(line))) {
      const tag = lines[0].startsWith('- ') ? 'ul' : 'ol';
      const items = lines.map(line => `<li>${guideText(line.replace(marker, ''))}</li>`).join('');
      return `<${tag}>${items}</${tag}>`;
    }
    return `<p>${guideText(block)}</p>`;
  }).join('\n');
}

function helpPage(article) {
  const title = article?.label ?? 'Help library';
  const navigation = article ? '<a href="/help">Help library</a>' : '<a href="/">Support desk</a>';
  const body = article ? guideBody(readArticle(article.id)) : `<ul>${articles.map(({ id, label }) =>
    `<li><a href="/help/${id}">${escapeHtml(label)}</a></li>`).join('')}</ul>`;
  return supportPage(title, `
    <nav class="breadcrumb" aria-label="Help navigation">${navigation}</nav>
    <article class="panel" aria-labelledby="help-title">
      <header class="ticket-header"><h1 id="help-title">${escapeHtml(title)}</h1></header>
      <div class="block help-body">${body}</div>
    </article>`, 'frame help-page');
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

function createDemoServer({
  generateNote = null,
  recommend = generateNote && (ticket => runWorkflow(workflowInput(ticket), generateNote))
} = {}) {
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
    const helpRoute = req.method === 'GET' && /^\/help(?:\/([a-z0-9-]+))?\/?$/.exec(req.url);
    if (helpRoute) {
      const article = articles.find(({ id }) => id === helpRoute[1]);
      if (helpRoute[1] && !article) return send(res, 404, 'text/plain', 'Help article not found.');
      try {
        return send(res, 200, 'text/html', helpPage(article));
      } catch {
        return send(res, 500, 'text/plain', 'Help article unavailable.');
      }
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
    if (!recommend) return json(res, 503, { error: 'Set OPENAI_API_KEY to use the troubleshooting assistant.' });
    try {
      return json(res, 200, await recommend(c));
    } catch {
      return json(res, 502, { error: 'The agent could not return a recommendation. Try again.' });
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
  let recommend;
  const tracingEnabled = env.DEMO_TRACING === '1';
  if (env.OPENAI_API_KEY) {
    const { createDemoRecommendation } = await import('./agent.mjs');
    recommend = createDemoRecommendation({
      apiKey: env.OPENAI_API_KEY,
      model: env.OPENAI_MODEL || defaultModel,
      tracingEnabled
    });
  }
  const port = Number(env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set PORT to a valid TCP port.');
  const server = createDemoServer({ recommend });
  server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? 'Port already in use. Try PORT=3001.' : 'Could not start demo.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log('Open http://127.0.0.1:' + port);
    console.log(recommend ? 'OpenAI project key configured.' : 'Set OPENAI_API_KEY in the shared .env or demo/.env to enable recommendations.');
    if (recommend && tracingEnabled) console.log('OpenAI tracing enabled. Trace IDs will appear here.');
  });
  return server;
}

if (require.main === module) start().catch(e => {
  console.error(e.code === 'ERR_MODULE_NOT_FOUND' ? 'Install the demo dependencies with npm ci --prefix demo.' : e.message);
  process.exitCode = 1;
});
module.exports = { createDemoServer };
