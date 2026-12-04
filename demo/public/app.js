'use strict';

const byId = id => document.getElementById(id);
const picker = byId('case-select');
const suggest = byId('suggest');
const result = byId('result');
const placeholder = result.firstElementChild.textContent;
const caseMap = new Map();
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
  activeRequest?.abort();
  activeRequest = null;
  const c = caseMap.get(picker.value);
  if (!c) return;
  suggest.disabled = false;
  result.setAttribute('aria-busy', 'false');
  byId('ticket-key').textContent = c.key;
  byId('ticket-title').textContent = c.title;
  byId('report').textContent = c.report;
  const logVersion = c.log.version;
  const conflictingSource = c.additionalEvidence.find(source => source.version && source.version !== logVersion);
  let versionText = logVersion || 'Not recorded in the log';
  if (logVersion && conflictingSource) {
    versionText = `Conflict (${logVersion} in the log, ${conflictingSource.version} in the deployment record)`;
  }
  byId('connector-version').textContent = versionText;
  byId('attempts').replaceChildren(...c.previousAttempts.map(text => node('li', text)));
  byId('log-source').textContent = c.log.filename;
  byId('log').textContent = c.log.text;
  byId('other-evidence').replaceChildren(...c.additionalEvidence.map(e => node('pre', e.text)));
  message(placeholder);
}

function showResult(data) {
  result.replaceChildren(...data.blocks.map(renderBlock));
}

function renderBlock(block) {
  if (block.type === 'heading') return node('h2', block.text);
  if (block.type === 'paragraph') return node('p', block.text);
  if (block.type === 'ordered_list' || block.type === 'bullet_list') {
    const list = node(block.type === 'ordered_list' ? 'ol' : 'ul', null, 'compact');
    list.append(...block.items.map(item => node('li', item)));
    return list;
  }
  if (block.type === 'link') {
    const link = node('a', block.text);
    link.href = block.href;
    if (block.newTab) {
      link.target = '_blank';
      link.rel = 'noopener';
      link.setAttribute('aria-label', block.text + ' (opens in a new tab or window)');
    }
    const line = node('p');
    line.append(link);
    return line;
  }
  const source = node('details');
  source.append(node('summary', block.text), node('pre', block.sourceText));
  return source;
}

picker.addEventListener('change', showTicket);
suggest.addEventListener('click', async () => {
  if (suggest.disabled) return;
  const caseId = picker.value;
  const controller = new AbortController();
  activeRequest = controller;
  suggest.disabled = true;
  result.setAttribute('aria-busy', 'true');
  result.replaceChildren();

  try {
    const response = await fetch('/api/suggest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caseId }),
      signal: controller.signal
    });
    const data = await response.json();
    if (activeRequest === controller) {
      if (response.ok) showResult(data);
      else message(data.error);
    }
  } catch {
    if (activeRequest === controller) message('The demo could not return a result. Check the local server and try again.');
  } finally {
    if (activeRequest === controller) {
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
    showTicket();
  } catch {
    message('Start the local demo server and refresh this page.');
  }
})();
