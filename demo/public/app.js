'use strict';

const byId = id => document.getElementById(id);
const picker = byId('case-select');
const suggest = byId('suggest');
const result = byId('result');
const caseMap = new Map();
let runSerial = 0;
let activeRequest;

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function message(text) {
  result.replaceChildren(node('div', text, 'placeholder'));
}

function showTicket() {
  runSerial++;
  activeRequest?.abort();
  activeRequest = null;
  const c = caseMap.get(picker.value);
  if (!c) return;
  suggest.disabled = false;
  result.setAttribute('aria-busy', 'false');
  byId('ticket-key').textContent = c.key;
  byId('ticket-title').textContent = c.title;
  byId('report').textContent = c.report;
  byId('attempts').replaceChildren(...c.previousAttempts.map(text => node('li', text)));
  byId('log-source').textContent = c.log.filename;
  byId('log').textContent = c.log.text;
  byId('other-evidence').replaceChildren(...c.additionalEvidence.map(e => node('pre', e.text)));
  const articles = c.articles.map(a => {
    const li = node('li');
    const article = node('details');
    article.id = 'article-' + a.id;
    const title = node('summary', a.label);
    title.append(node('small', a.versionLine ? 'Version ' + a.versionLine + '.x' : 'General guidance'));
    article.append(title, node('pre', a.text, 'article-text'));
    li.append(article);
    return li;
  });
  byId('help-articles').replaceChildren(...(articles.length ? articles : [node('li', 'No articles returned.')]));
  message('See one next step, its evidence, and what could not be verified.');
}

function showResult(data) {
  const stop = data.status !== 'recommend';
  const parts = [
    node('span', data.mode, 'result-label' + (stop ? ' stop' : '')),
    node('h2', data.label)
  ];
  if (data.nextStep) {
    const next = node('section', null, 'next-step');
    next.append(node('h3', 'Next step'), node('p', data.nextStep, 'action'));
    parts.push(next);
  }
  if (data.gap) {
    const gap = node('section', null, 'gap');
    gap.append(node('h3', 'What’s missing or unresolved'), node('p', data.gap));
    parts.push(gap);
  } else if (data.detail) {
    parts.push(node('h3', 'Why this applies', 'result-subhead'), node('p', data.detail, 'detail'));
  }

  if (data.evidence?.length) {
    const list = node('ul', null, 'evidence');
    for (const source of data.evidence) {
      const li = node('li');
      const label = node('strong', source.kind + ' · ' + source.label);
      const target = source.id === 'log' ? byId('log') :
        source.id === 'help-search' ? byId('help-articles') : byId('article-' + source.id);
      if (target) {
        const link = node('a', label.textContent);
        link.href = '#' + target.id;
        link.addEventListener('click', event => {
          event.preventDefault();
          if (target.tagName === 'DETAILS') target.open = true;
          const focus = target.querySelector('summary') || target;
          if (focus === target) focus.tabIndex = -1;
          focus.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'nearest' });
        });
        label.replaceChildren(link);
      }
      li.append(label, node('span', source.text));
      list.append(li);
    }
    parts.push(node('h3', 'Evidence', 'result-subhead'), list);
  }
  if (data.modelRationale) {
    parts.push(node('h3', 'Agent explanation', 'result-subhead'), node('p', data.modelRationale, 'detail'));
  }
  if (data.toolUsed === 'get_approved_help_article') {
    parts.push(node('p', 'Used tool: Get approved help article', 'tool-note'));
  }
  result.replaceChildren(...parts);
}

picker.addEventListener('change', showTicket);
suggest.addEventListener('click', async () => {
  if (suggest.disabled) return;
  const caseId = picker.value;
  const run = ++runSerial;
  const controller = new AbortController();
  activeRequest = controller;
  suggest.disabled = true;
  result.setAttribute('aria-busy', 'true');
  message('Checking the ticket, log, and help articles…');

  try {
    const response = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caseId }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error('Request failed');
    const data = await response.json();
    if (run === runSerial) showResult(data);
  } catch {
    if (run === runSerial) message('The demo could not return a result. Check the local server and try again.');
  } finally {
    if (run === runSerial) {
      result.setAttribute('aria-busy', 'false');
      suggest.disabled = false;
      activeRequest = null;
    }
  }
});

(async () => {
  try {
    const response = await fetch('/api/cases');
    if (!response.ok) throw new Error('Could not load tickets');
    const data = await response.json();
    for (const c of data.cases) caseMap.set(c.id, c);
    picker.replaceChildren(...data.cases.map(c => {
      const option = node('option', c.key + ' · ' + c.label);
      option.value = c.id;
      return option;
    }));
    picker.disabled = false;
    byId('connection').textContent = data.apiConfigured ? 'OpenAI key configured' : 'Rules-only rehearsal';
    byId('connection').classList.toggle('live', data.apiConfigured);
    showTicket();
  } catch {
    byId('connection').textContent = 'Demo unavailable';
    message('Start the local demo server and refresh this page.');
  }
})();
