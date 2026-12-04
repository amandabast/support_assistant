const {
  marker, attemptedLine, connectionAttemptedLine, syntheticTicket, logs, deployment, articles, edgeScenarios
} = require('./fixtures.cjs');

function descriptionText(node) {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return node.text || '';
  return Array.isArray(node.content) ? node.content.map(descriptionText).join(' ') : '';
}

function optionalScenario(key, raw) {
  if (!raw || !/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) return null;
  try {
    const mapping = JSON.parse(raw);
    if (!mapping || Array.isArray(mapping) || typeof mapping !== 'object' || !Object.hasOwn(mapping, key)) return null;
    return edgeScenarios.includes(mapping[key]) ? mapping[key] : null;
  } catch {
    return null;
  }
}

function readDemoContext(extension, env) {
  const issue = extension?.issue;
  const verified = (env.DEMO_VERIFIED_ISSUE || '').trim().toUpperCase();
  const missing = (env.DEMO_MISSING_ISSUE || '').trim().toUpperCase();
  const key = issue?.key;
  if (!verified || !missing || verified === missing || !key || !/^\d+$/.test(String(issue?.id ?? ''))) return null;
  const scenario = key === verified ? 'verified' : key === missing ? 'missing' : optionalScenario(key, env.DEMO_EDGE_ISSUES);
  return scenario ? { key, id: String(issue.id), scenario } : null;
}

function makePlan({ description, scenario, catalog = articles }) {
  const text = descriptionText(description);
  const connectionAlreadyTried = text.includes(connectionAttemptedLine);
  if (!text.includes(marker) || !text.includes(attemptedLine) || !Object.hasOwn(logs, scenario) ||
      (scenario === 'already_tried' && !connectionAlreadyTried)) {
    return { status: 'setup', label: 'Use a synthetic demo ticket', detail: 'Check the demo marker and attempted-step text from the README.', evidence: [] };
  }

  const log = logs[scenario];
  const ticket = connectionAlreadyTried
    ? { ...syntheticTicket, text: syntheticTicket.text + ' ' + connectionAttemptedLine }
    : syntheticTicket;
  const evidence = [ticket, log];
  const versionSources = scenario === 'conflict' ? [log, deployment] : [log];
  const reportedVersions = new Set(versionSources.map(s => s.version).filter(Boolean));
  const disagreement = reportedVersions.size > 1;
  if (reportedVersions.size !== 1 || !log.version) {
    return {
      status: 'clarify', label: 'Version not verified', action: 'Can you confirm the installed connector version?',
      detail: disagreement
        ? 'The failed-run log and deployment record disagree. No version-specific advice was selected.'
        : 'The failed-run log does not include a version. No version-specific advice was selected.',
      evidence: disagreement ? [...evidence, deployment] : evidence
    };
  }

  const line = /^(\d+\.\d+)\.\d+$/.exec(log.version)?.[1];
  // The empty result fixture simulates a successful KB lookup returning zero records.
  const searchResults = scenario === 'empty_kb' ? [] : catalog;
  const compatible = searchResults.filter(a => a.versionLine && a.versionLine === line);
  if (!compatible.length) {
    return {
      status: 'manual', reason: 'no_article', label: 'No applicable help article found',
      detail: searchResults.length
        ? 'The connector version is verified, but none of the mock articles covers it. Route to manual support review.'
        : 'The connector version is verified, but the mock help search returned no articles. Route to manual support review.',
      evidence
    };
  }

  const attempted = new Set(['restart']);
  if (connectionAlreadyTried) attempted.add('check-connection');
  const approved = compatible.filter(a => !attempted.has(a.actionId));
  if (approved.length !== 1) {
    return {
      status: 'manual', reason: approved.length ? 'ambiguous' : 'steps_tried', label: 'Review the case manually',
      detail: approved.length
        ? 'More than one compatible, untried action remains. The demo did not choose between them.'
        : 'The applicable article’s action was already tried. Do not suggest it again.',
      evidence: approved.length ? evidence : [...evidence, ...compatible.map(a => ({ ...a, text: 'This article’s step was already attempted.' }))]
    };
  }

  const article = approved[0];
  return {
    status: 'recommend', label: 'Suggested next step', action: article.action,
    detail: 'The failed-run log matches the article’s version range. The ticket records that a restart was already tried.',
    evidence: [...evidence, { ...article, text: article.action }]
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
