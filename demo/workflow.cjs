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
  const approved = compatible.filter(a => !attempted.has(a.actionId));
  if (approved.length !== 1) {
    return {
      status: 'manual', reason: approved.length ? 'ambiguous' : 'steps_tried', label: 'Review the case manually',
      nextStep: manualReview,
      detail: approved.length
        ? 'More than one compatible, untried action remains. The demo did not choose between them.'
        : 'The applicable article’s action was already tried. Do not suggest it again.',
      evidence: approved.length ? evidence : [...evidence, ...compatible.map(a => ({ ...a, text: 'This article’s step was already attempted.' }))]
    };
  }

  const article = approved[0];
  return {
    status: 'recommend', label: 'Suggested next step', nextStep: article.action,
    detail: 'The failed-run log matches the article’s version range. The ticket records that a restart was already tried.',
    evidence: [...evidence, { ...article, text: article.action }]
  };
}

function hasExactCitations(ids, evidence) {
  return Array.isArray(ids) && ids.length === evidence.length && evidence.every(source => ids.includes(source.id));
}

async function runWorkflow(input, generateNote) {
  const plan = makePlan(input);
  const candidates = plan.status === 'clarify' ? [] : findCandidates(input);
  const relatedTickets = candidates.slice(0, displayLimit);
  const noArticle = plan.reason === 'no_article';
  const fallbackLead = noArticle ? historicalLead(candidates, input) : null;
  const addHistory = (tickets, lead) => ({
    ...plan,
    relatedTickets: tickets,
    candidateTickets: candidates.map(({ id, title }) => ({ id, title })),
    ...(lead ? { historicalLead: lead, nextStep: 'Review the prior resolution before choosing a fix.' } : {})
  });
  const leadTicket = fallbackLead && candidates.find(t => t.id === fallbackLead.ticketId);
  const fallbackTickets = leadTicket ? [leadTicket, ...relatedTickets.filter(t => t !== leadTicket)].slice(0, displayLimit) : relatedTickets;
  const fallback = addHistory(fallbackTickets, fallbackLead);

  if (plan.status !== 'recommend' && !fallbackLead) return { ...fallback, mode: 'Rules check' };
  if (!generateNote) return { ...fallback, mode: 'Rules only · API key not configured' };

  try {
    const note = await generateNote(plan.evidence, candidates);
    const rationale = note?.rationale?.trim();
    const related = chooseRelated(candidates, note?.related_tickets);
    if (rationale && rationale.length < 300 && hasExactCitations(note.evidence_ids, plan.evidence) && related) {
      const lead = noArticle ? historicalLead(related, input) : null;
      return { ...addHistory(related, lead), relatedReviewed: true, modelRationale: rationale,
        toolUsed: note.toolUsed, mode: 'Agents SDK · live explanation' };
    }
  } catch {
    // An API failure never hides verified evidence.
  }
  return { ...fallback, mode: 'Rules only · AI note unavailable' };
}

module.exports = { makePlan, runWorkflow };
