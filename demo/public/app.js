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

function ticketLink(id, title = id) {
  const link = node('a', title);
  link.href = '/tickets/' + encodeURIComponent(id);
  link.target = '_blank';
  link.rel = 'noopener';
  link.setAttribute('aria-label', title + ' (opens in a new tab or window)');
  return link;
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
  const stop = data.status !== 'recommend';
  const parts = [];
  if (!data.relatedReviewed) {
    parts.push(node('span', data.mode, 'result-label'));
  }
  parts.push(node('h2', data.label));
  const next = node('section', null, 'next-step');
  if (!stop) {
    const steps = node('ol', null, 'compact');
    steps.append(...data.steps.map(step => node('li', step)));
    next.append(steps);
  } else {
    next.append(node('h3', 'Next step'), node('p', data.nextStep, 'action'));
  }
  parts.push(next);
  if (stop) {
    const gap = node('section', null, 'gap');
    gap.append(node('h3', 'What’s missing or unresolved'), node('p', data.detail));
    parts.push(gap);
  } else {
    parts.push(node('h3', 'Why this applies', 'result-subhead'), node('p', data.detail, 'detail'));
  }

  if (data.historicalLead) {
    const { ticketId, check } = data.historicalLead;
    const lead = node('section', null, 'next-step');
    const note = node('p', 'From completed ticket ');
    note.append(ticketLink(ticketId), ' · Not an approved fix. Confirm it fits before trying.');
    lead.append(node('h3', 'Historical lead for technician review'), node('p', check, 'action'), note);
    parts.push(lead);
  }

  if (data.evidence.length) {
    parts.push(node('h3', 'Evidence', 'result-subhead'), evidenceList(data.evidence));
  }
  if (data.explanation) {
    parts.push(node('h3', 'Agent explanation', 'result-subhead'), node('p', data.explanation, 'detail'));
  }
  parts.push(...relatedTicketDetails(data));
  result.replaceChildren(...parts);
}

function evidenceList(sources) {
  const list = node('ul', null, 'evidence');
  for (const source of sources) {
    const item = node('li');
    const title = source.kind + ' · ' + source.label;
    if (source.articleText) {
      const article = node('details', null, 'selected-article');
      article.append(node('summary', title), node('pre', source.articleText, 'article-text'));
      item.append(article);
    } else {
      const label = node('strong', title);
      if (source.id === 'log') {
        const link = node('a', title);
        link.href = '#log';
        label.replaceChildren(link);
      }
      item.append(label, node('span', source.text));
    }
    list.append(item);
  }
  return list;
}

function relatedTicketDetails(data) {
  const parts = [node('h3', 'Related completed tickets', 'result-subhead')];
  const relatedLabel = data.relatedReviewed ? 'Agent-reviewed matches' : 'Matched by version and keywords';
  if (!data.relatedTickets.length) {
    const empty = data.status === 'clarify' ? 'Verify the connector version before comparing past cases.' :
      data.relatedReviewed ? 'The agent found no meaningful match among the candidates.' :
      'No completed ticket matched the version and failure keywords in the last 30 days.';
    parts.push(node('p', empty, 'detail'));
  } else {
    parts.push(node('p', relatedLabel + ' · Not approved guidance', 'detail'));
    const related = node('ul', null, 'evidence');
    for (const ticket of data.relatedTickets) {
      const item = node('li');
      const title = node('strong');
      title.append(ticketLink(ticket.id, ticket.id + ' · ' + ticket.title));
      item.append(
        title,
        node('p', 'Version ' + ticket.version + ' · Completed ' + ticket.completedOn, 'source-file'),
        node('p', ticket.why || 'Shared keywords: ' + ticket.matchedKeywords.join(', ')),
        node('p', ticket.summary, 'detail')
      );
      if (ticket.status === 'Completed') {
        const notes = node('div', null, 'ticket-resolution');
        notes.append(node('strong', 'Resolution notes'),
          node('p', ticket.resolution || 'No resolution notes were recorded.', 'resolution-text'));
        item.append(notes);
      }
      related.append(item);
    }
    parts.push(related);
  }
  if (data.candidateTickets.length) {
    const shortlist = node('details');
    const count = data.candidateTickets.length;
    const label = data.relatedReviewed ? 'Candidates compared' : 'Candidates matched by rules';
    const items = node('ul', null, 'evidence');
    for (const ticket of data.candidateTickets) {
      const item = node('li');
      item.append(ticketLink(ticket.id, ticket.id + ' · ' + ticket.title));
      items.append(item);
    }
    shortlist.append(node('summary', label + ': ' + count), items);
    parts.push(shortlist);
  }
  return parts;
}

picker.addEventListener('change', showTicket);
suggest.addEventListener('click', async () => {
  if (suggest.disabled) return;
  const caseId = picker.value;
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
    if (activeRequest === controller) showResult(data);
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
