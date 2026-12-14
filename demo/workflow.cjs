const { findCandidates } = require('./related-tickets.cjs');
const { readArticle } = require('./fixtures/source-files.cjs');

function makePlan({ ticket, log, previousAttempts = [], additionalEvidence = [], catalog }) {
  const line = /^(\d+\.\d+)\.\d+$/.exec(log.version)?.[1];
  return {
    evidence: [ticket, log, { id: 'attempts', kind: 'Ticket notes', text: previousAttempts.join('\n') }, ...additionalEvidence],
    articleCandidates: catalog.filter(article => article.versionLine === line)
  };
}

async function runWorkflow(input, generateNote, runValidation = validate => validate()) {
  const plan = makePlan(input);
  const candidates = findCandidates(input);
  const note = await generateNote(plan.evidence, candidates, plan.articleCandidates);
  return runValidation(() => validateRecommendation(note, plan, candidates));
}

function validateRecommendation(note, plan, candidates) {
  const blocks = note?.blocks;
  if (!Array.isArray(blocks) || !blocks.length) throw invalidResponse();

  const sources = new Map(plan.evidence.map(({ id, text, excerpt }) => [id, {
    text: excerpt ?? text, href: id === 'log' ? '#log' : undefined
  }]));
  for (const ticket of candidates) {
    sources.set(ticket.id, {
      text: ticket.resolution || ticket.summary, href: '/tickets/' + encodeURIComponent(ticket.id), newTab: true
    });
  }
  const references = new Set(blocks.map(block => block?.source_id).filter(id => id != null));
  const citedArticles = plan.articleCandidates.filter(article => references.has(article.id));
  for (const { id, label } of citedArticles) {
    sources.set(id, { label, text: readArticle(id), href: '/help/' + encodeURIComponent(id), newTab: true });
  }

  const articleLinks = citedArticles.map(({ id, label }) => ({ text: label, href: sources.get(id).href, newTab: true }));
  const ticketLinks = new Map(candidates.map(({ id }) => [id, { text: id, href: sources.get(id).href, newTab: true }]));
  const output = blocks.map(block => {
    const resolved = resolveBlock(block, sources);
    if (resolved.type === 'link') return resolved;
    const text = resolved.items ?? [resolved.text, resolved.sourceText ?? ''];
    const inlineLinks = resolved.type === 'source' ? [] : articleLinks.filter(link => text.some(part => part.includes(link.text)));
    const ticketIds = new Set(text.flatMap(part => part.match(/\bHIST-\d+\b/g) ?? []));
    for (const id of ticketIds) {
      if (ticketLinks.has(id)) inlineLinks.push(ticketLinks.get(id));
    }
    return inlineLinks.length ? { ...resolved, inlineLinks } : resolved;
  });
  const hasSource = references.size || output.some(block => block.inlineLinks?.length);
  if (!hasSource || !output.some(block => ['paragraph', 'ordered_list', 'bullet_list'].includes(block.type))) {
    throw invalidResponse();
  }
  // Keep cited articles clickable even if the model only used their IDs.
  for (const { id, label } of citedArticles) {
    if (!blocks.some(block => block.type === 'link' && block.source_id === id)) {
      output.push(resolveBlock({ type: 'link', text: label, source_id: id }, sources));
    }
  }
  return { blocks: output };
}

function invalidResponse() {
  return new Error('The agent did not return a valid sourced recommendation.');
}

function resolveBlock(block, sources) {
  const { type, text, items, source_id } = block ?? {};
  const source = sources.get(source_id);
  if (source_id !== null && !source) throw invalidResponse();
  if (type === 'ordered_list' || type === 'bullet_list') {
    if (!Array.isArray(items) || !items.length || items.some(item => typeof item !== 'string' || !item.trim())) {
      throw invalidResponse();
    }
    return { type, items };
  }
  if (typeof text !== 'string' || !text.trim()) throw invalidResponse();
  if (type === 'link' && source?.href) return { type, text: source.label ?? text, href: source.href, newTab: source.newTab };
  if (type === 'source' && source?.text) return { type, text, sourceText: source.text };
  if (type === 'heading' || type === 'paragraph') return { type, text };
  throw invalidResponse();
}

module.exports = { makePlan, runWorkflow };
