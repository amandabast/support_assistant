const { asOf, tickets } = require('./fixtures/completed-tickets.json');
const cutoff = new Date(Date.parse(asOf) - 30 * 86_400_000).toISOString().slice(0, 10);
const displayLimit = 2;
const candidateLimit = 8;

// Match failure-specific terms, not generic words such as “sync” or “failed.”
const keywords = text => new Set(text.toLowerCase().match(/\b(?:connection|source|establish|timeout|processing|credentials)\b/g));

function findCandidates(input) {
  const { ticket, log } = input;
  const query = keywords(ticket.text + ' ' + log.excerpt);
  return tickets
    .filter(t => t.status === 'Completed' && t.version === log.version && t.completedOn >= cutoff && t.completedOn <= asOf)
    .map(t => {
      const terms = keywords(t.title + ' ' + t.summary);
      return { ...t, matchedKeywords: [...query].filter(word => terms.has(word)) };
    })
    .filter(t => t.matchedKeywords.length >= 2)
    .sort((a, b) => b.matchedKeywords.length - a.matchedKeywords.length || b.completedOn.localeCompare(a.completedOn))
    .slice(0, candidateLimit);
}

function chooseRelated(candidates, choices) {
  if (!Array.isArray(choices) || choices.length > displayLimit ||
      new Set(choices.map(choice => choice.id)).size !== choices.length) return null;
  const selected = choices.map(({ id, why }) => {
    const ticket = candidates.find(candidate => candidate.id === id);
    const explanation = typeof why === 'string' && why.trim();
    return ticket && explanation && explanation.length <= 160 ? { ...ticket, why: explanation } : null;
  });
  return selected.every(Boolean) ? selected : null;
}

// Only demo-authored read-only checks are eligible; never generate an action from free text.
function historicalLead(related, input) {
  if (!input.log.stage) return null;
  const eligible = related.filter(t => t.failureStage === input.log.stage && t.reviewCheck &&
    !input.attemptedActions.includes(t.reviewCheck.actionId));
  if (eligible.length !== 1) return null;
  const { id, resolution, reviewCheck } = eligible[0];
  return { ticketId: id, resolution, check: reviewCheck.text };
}

module.exports = { findCandidates, chooseRelated, historicalLead, displayLimit };
