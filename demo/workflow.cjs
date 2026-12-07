const { findCandidates } = require('./related-tickets.cjs');
const { readArticle } = require('./fixtures/source-files.cjs');

function makePlan({ ticket, log, additionalEvidence = [], attemptedActions, catalog }) {
  const evidence = [ticket, log, ...additionalEvidence];
  const disagreement = log.version && additionalEvidence.some(source => source.version && source.version !== log.version);
  const line = /^(\d+\.\d+)\.\d+$/.exec(log.version)?.[1];
  if (!line || disagreement) return { evidence, articleCandidates: [], versionVerified: false };
  const attempted = new Set(attemptedActions);
  return {
    evidence,
    versionVerified: true,
    articleCandidates: catalog.filter(article => article.versionLine === line && !attempted.has(article.actionId))
  };
}

async function runWorkflow(input, generateNote) {
  const plan = makePlan(input);
  const candidates = plan.versionVerified ? findCandidates(input) : [];
  const note = await generateNote(plan.evidence, candidates, plan.articleCandidates, plan.versionVerified);
  const blocks = note?.blocks;
  if (!Array.isArray(blocks) || !blocks.length || blocks.length > 24) throw invalidResponse();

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
  if (citedArticles.length > 1 || candidates.filter(ticket => references.has(ticket.id)).length > 2) {
    throw invalidResponse();
  }
  for (const { id, label } of citedArticles) {
    sources.set(id, { label, text: readArticle(id), href: '/help/' + encodeURIComponent(id), newTab: true });
  }

  const output = blocks.map(block => resolveBlock(block, sources));
  if (!output.some(block => ['paragraph', 'ordered_list', 'bullet_list'].includes(block.type)) || !references.size) {
    throw invalidResponse();
  }
  // Keep the chosen article clickable even if the model only cited its ID.
  const article = citedArticles[0];
  if (article && !blocks.some(block => block.type === 'link' && block.source_id === article.id)) {
    output.push(resolveBlock({ type: 'link', text: article.label, source_id: article.id }, sources));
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
    if (!Array.isArray(items) || !items.length || items.length > 8 ||
        items.some(item => typeof item !== 'string' || !item.trim() || item.length > 700)) {
      throw invalidResponse();
    }
    return { type, items };
  }
  if (typeof text !== 'string' || !text.trim() || text.length > 3000) throw invalidResponse();
  if (type === 'link' && source?.href) return { type, text: source.label ?? text, href: source.href, newTab: source.newTab };
  if (type === 'source' && source?.text) return { type, text, sourceText: source.text };
  if (type === 'heading' || type === 'paragraph') return { type, text };
  throw invalidResponse();
}

module.exports = { makePlan, runWorkflow };
