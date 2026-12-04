const { marker, attemptedLine, syntheticTicket, logs, articles } = require('./fixtures.cjs');

function descriptionText(node) {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  return Array.isArray(node.content) ? node.content.map(descriptionText).join(' ') : '';
}

function readDemoContext(extension, env) {
  const issue = extension?.issue;
  const verified = (env.DEMO_VERIFIED_ISSUE || '').trim().toUpperCase();
  const missing = (env.DEMO_MISSING_ISSUE || '').trim().toUpperCase();
  const key = issue?.key;
  if (!verified || !missing || verified === missing || !key || !/^\d+$/.test(String(issue?.id ?? ''))) return null;
  const scenario = key === verified ? 'verified' : key === missing ? 'missing' : null;
  return scenario ? { key, id: String(issue.id), scenario } : null;
}

function makePlan({ description, scenario, catalog = articles }) {
  const text = descriptionText(description);
  if (!text.includes(marker) || !text.includes(attemptedLine) || !Object.hasOwn(logs, scenario)) {
    return { status: 'setup', label: 'Use a synthetic demo ticket', detail: 'Add the exact demo marker and restart sentence from the README.', evidence: [] };
  }
  const log = logs[scenario];
  const attempted = new Set(['restart']);
  if (!log.version) {
    return {
      status: 'clarify', label: 'Version not verified', action: 'Can you confirm the installed connector version?',
      detail: 'The failed-run log does not include a version. No version-specific advice was selected.',
      evidence: [log, syntheticTicket]
    };
  }
  const line = /^(\d+\.\d+)\.\d+$/.exec(log.version)?.[1];
  const approved = catalog.filter(a => a.versionLine && a.versionLine === line && !attempted.has(a.actionId));
  if (approved.length !== 1) {
    return {
      status: 'manual', label: 'Review the case manually',
      detail: 'The demo could not identify one applicable, untried action.', evidence: [log, syntheticTicket]
    };
  }
  const article = approved[0];
  return {
    status: 'recommend', label: 'Suggested next step', action: article.action,
    detail: 'The failed-run log matches the article’s version range. The ticket records that a restart was already tried.',
    evidence: [syntheticTicket, log, { ...article, text: article.action }]
  };
}

function isValidNote(note, evidence) {
  if (typeof note?.rationale !== 'string' || !note.rationale.trim() || note.rationale.length > 380) return false;
  const allowed = evidence.map(x => x.id);
  const ids = note.evidence_ids;
  return Array.isArray(ids) && ids.length === allowed.length &&
    new Set(ids).size === ids.length && allowed.every(id => ids.includes(id));
}

async function runWorkflow(input, generateNote) {
  const plan = makePlan(input);
  if (plan.status !== 'recommend') return { ...plan, mode: 'Rules check' };
  if (!generateNote) return { ...plan, mode: 'Rules only · API key not configured' };
  try {
    const note = await generateNote(plan.evidence);
    if (!isValidNote(note, plan.evidence)) throw new Error('invalid_evidence');
    return { ...plan, modelRationale: note.rationale.trim(), mode: 'OpenAI rationale + verified rule' };
  } catch {
    return { ...plan, mode: 'Rules only · AI note unavailable' };
  }
}

module.exports = { descriptionText, readDemoContext, makePlan, isValidNote, runWorkflow };
