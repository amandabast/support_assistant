const { articles, readLog } = require('./fixtures/source-files.cjs');

const deployment = {
  id: 'deployment',
  kind: 'Deployment record',
  label: 'Same connector',
  text: 'The deployment record reports connector version 2.5.0.',
  version: '2.5.0'
};

const cases = [
  { id: 'verified', key: 'SUP-104', label: 'Verified version' },
  { id: 'no_article', key: 'SUP-105', label: 'No compatible article' },
  { id: 'missing', key: 'SUP-106', label: 'Version missing' },
  { id: 'verified_patch', key: 'SUP-107', label: 'Compatible patch release' },
  { id: 'conflict', key: 'SUP-108', label: 'Conflicting version evidence' },
  { id: 'empty_kb', key: 'SUP-109', label: 'Empty help search' },
  { id: 'already_tried', key: 'SUP-110', label: 'Approved step already tried' },
  { id: 'no_article_no_history', key: 'SUP-111', label: 'No article or prior resolution' },
  { id: 'processing_timeout', key: 'SUP-112', label: 'Same version, different failure' }
].map(c => ({
  ...c,
  title: 'Overnight sync failed; sales dashboard is out of date',
  report: 'Our overnight sync failed and the sales dashboard hasn’t refreshed. We tried restarting the sync, but it still failed.',
  previousAttempts: ['Restarted the sync; the failure persisted.',
    ...(c.id === 'already_tried' ? ['Checked the connector’s connection status.'] : [])],
  attemptedActions: c.id === 'already_tried' ? ['restart', 'check-connection'] : ['restart'],
  log: readLog(c.id),
  additionalEvidence: c.id === 'conflict' ? [deployment] : [],
  catalog: c.id === 'empty_kb' ? [] : articles
}));

function workflowInput(c) {
  return {
    ticket: { id: 'ticket', kind: 'Ticket', label: 'Failed overnight sync',
      text: [c.report, ...c.previousAttempts].join(' ') },
    log: c.log,
    additionalEvidence: c.additionalEvidence,
    attemptedActions: c.attemptedActions,
    catalog: c.catalog
  };
}

module.exports = { cases, workflowInput };
