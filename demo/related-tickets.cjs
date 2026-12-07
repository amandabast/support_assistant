const { asOf, tickets } = require('./fixtures/completed-tickets.json');
const cutoff = new Date(Date.parse(asOf) - 30 * 86_400_000).toISOString().slice(0, 10);

// Match failure-specific terms, not generic words such as “sync” or “failed.”
const keywords = text => new Set(text.toLowerCase().match(/\b(?:connection|source|establish|timeout|processing|credentials)\b/g));

function findCandidates(input) {
  const { ticket, log, previousAttempts = [] } = input;
  const query = keywords([ticket.text, ...previousAttempts, log.excerpt].join(' '));
  return tickets.filter(candidate => {
    const date = candidate.updatedOn ?? candidate.completedOn;
    if (!date || date < cutoff || date > asOf) return false;
    const terms = keywords(candidate.title + ' ' + candidate.summary);
    return [...query].filter(word => terms.has(word)).length >= 2;
  });
}

module.exports = { findCandidates };
