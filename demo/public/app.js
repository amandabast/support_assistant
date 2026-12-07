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
  byId('connector-version').textContent = c.log.version || 'Not recorded in the log';
  byId('attempts').replaceChildren(...c.previousAttempts.map(text => node('li', text)));
  byId('log-source').textContent = c.log.filename;
  byId('log').textContent = c.log.text;
  byId('other-evidence').replaceChildren(...c.additionalEvidence.map(e => node('pre', e.text)));
  message(placeholder);
}

function showResult(data) {
  result.replaceChildren(...data.blocks.map(renderBlock));
}

function linkNode({ text, href, newTab }) {
  const link = node('a', text);
  link.href = href;
  if (newTab) {
    link.target = '_blank';
    link.rel = 'noopener';
    link.setAttribute('aria-label', text + ' (opens in a new tab or window)');
  }
  return link;
}

function recommendationText(tag, text, inlineLinks) {
  if (!inlineLinks?.length) return node(tag, text);
  const linksByText = new Map(inlineLinks.map(link => [link.text, link]));
  const patterns = inlineLinks.map(({ text: label, href }) => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return href.startsWith('/tickets/') ? `\\b${escaped}\\b` : escaped;
  });
  const element = node(tag);
  for (const [index, part] of text.split(new RegExp('(' + patterns.join('|') + ')')).entries()) {
    element.append(index % 2 ? linkNode(linksByText.get(part)) : part);
  }
  return element;
}

function renderBlock(block) {
  if (block.type === 'heading') return recommendationText('h2', block.text, block.inlineLinks);
  if (block.type === 'paragraph') return recommendationText('p', block.text, block.inlineLinks);
  if (block.type === 'ordered_list' || block.type === 'bullet_list') {
    const list = node(block.type === 'ordered_list' ? 'ol' : 'ul', null, 'compact');
    list.append(...block.items.map(item => recommendationText('li', item, block.inlineLinks)));
    return list;
  }
  if (block.type === 'link') {
    const line = node('p');
    line.append(linkNode(block));
    return line;
  }
  const source = node('details');
  source.append(recommendationText('summary', block.text, block.inlineLinks),
    recommendationText('pre', block.sourceText, block.inlineLinks));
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
