const { findCandidates, chooseRelated, historicalLead, displayLimit } = require('./related-tickets.cjs');
const manualReview = 'Route this ticket to manual support review.';

function makePlan({ ticket, log, additionalEvidence = [], attemptedActions, catalog }) {
  const evidence = [ticket, log];
  const disagreement = log.version && additionalEvidence.some(source => source.version && source.version !== log.version);
  const line = /^(\d+\.\d+)\.\d+$/.exec(log.version)?.[1];
  if (!line || disagreement) {
    return {
      status: 'clarify', label: 'Version not verified', nextStep: 'Can you confirm the installed connector version?',
      detail: disagreement
        ? 'The failed-run log and deployment record disagree. No version-specific advice was selected.'
        : 'The failed-run log does not include a version. No version-specific advice was selected.',
      evidence: disagreement ? [...evidence, ...additionalEvidence] : evidence
    };
  }

  const compatible = catalog.filter(a => a.versionLine === line);
  if (!compatible.length) {
    const results = catalog.map(article => article.label + (article.versionLine ? '' : ' (general guidance)'));
    return {
      status: 'manual', reason: 'no_article', label: 'No applicable help article found', nextStep: manualReview,
      detail: results.length
        ? `No approved help article covers connector version ${log.version}.`
        : `The help search returned no articles for connector version ${log.version}.`,
      evidence: [...evidence, {
        id: 'help-search', kind: 'Mock help search', label: 'Search results checked',
        text: results.length ? `Returned: ${results.join('; ')}. None covers ${log.version}.` : 'No articles were returned.'
      }]
    };
  }

  const attempted = new Set(attemptedActions);
  const articleCandidates = compatible.filter(a => !attempted.has(a.actionId));
  return {
    status: 'manual',
    reason: articleCandidates.length ? 'context_unverified' : 'steps_tried',
    label: articleCandidates.length ? 'Article relevance not yet verified' : 'Review the case manually',
    detail: articleCandidates.length
      ? 'The listed articles match the version, but no article has been confirmed against this failure.'
      : 'The compatible article steps were already tried. Do not suggest them again.',
    nextStep: manualReview,
    evidence,
    articleCandidates
  };
}

function hasExactCitations(ids, evidence) {
  return Array.isArray(ids) && ids.length === evidence.length && evidence.every(source => ids.includes(source.id));
}

async function runWorkflow(input, generateNote) {
  const { articleCandidates = [], ...plan } = makePlan(input);
  const candidates = plan.status === 'clarify' ? [] : findCandidates(input);
  const relatedTickets = candidates.slice(0, displayLimit);
  const noArticle = plan.reason === 'no_article';
  const fallbackLead = noArticle ? historicalLead(candidates, input) : null;
  const addHistory = (tickets, lead) => ({
    ...plan,
    relatedTickets: tickets,
    candidateTickets: candidates.map(({ id, title }) => ({ id, title })),
    eligibleArticles: articleCandidates.map(({ id, label }) => ({ id, label })),
    ...(lead ? { historicalLead: lead, nextStep: 'Review the prior resolution before choosing a fix.' } : {})
  });
  const leadTicket = fallbackLead && candidates.find(t => t.id === fallbackLead.ticketId);
  const fallbackTickets = leadTicket ? [leadTicket, ...relatedTickets.filter(t => t !== leadTicket)].slice(0, displayLimit) : relatedTickets;
  const fallback = addHistory(fallbackTickets, fallbackLead);

  if (!articleCandidates.length && !fallbackLead) return { ...fallback, mode: 'Rules check' };
  if (!generateNote) return { ...fallback, mode: 'Rules only · API key not configured' };

  try {
    const note = await generateNote(plan.evidence, candidates, articleCandidates);
    const rationale = note?.rationale?.trim();
    const related = chooseRelated(candidates, note?.related_tickets);
    const article = articleCandidates.find(candidate => candidate.id === note?.article_id);
    const evidence = article ? [...plan.evidence, { ...article, text: article.action }] : plan.evidence;
    const validChoice = article || note?.article_id === null;

    if (validChoice && rationale && rationale.length < 300 && hasExactCitations(note.evidence_ids, evidence) && related) {
      const lead = noArticle ? historicalLead(related, input) : null;
      const selection = article
        ? { status: 'recommend', label: 'Suggested next step', reason: null, nextStep: article.action,
            detail: 'The agent selected this article from the version-compatible set.',
            evidence }
        : articleCandidates.length
          ? { label: 'No article selected for this failure', detail: 'The articles match the version, but the agent could not support a recommendation from the ticket evidence.' }
          : {};
      return { ...addHistory(related, lead), ...selection, relatedReviewed: true, modelRationale: rationale,
        toolUsed: note.toolUsed, mode: 'Agents SDK · live explanation' };
    }
  } catch {
    // An API failure never hides verified evidence.
  }
  return { ...fallback, mode: 'Rules only · AI note unavailable' };
}

module.exports = { makePlan, runWorkflow };
