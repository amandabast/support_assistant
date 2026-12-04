const { asOf, tickets } = require('./fixtures/completed-tickets.json');
const cutoff = new Date(Date.parse(asOf) - 30 * 86_400_000).toISOString().slice(0, 10);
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

module.exports = { findCandidates };
