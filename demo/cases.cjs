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
  { id: 'no_article_no_history', key: 'SUP-111', label: 'No same-version article or history' },
  { id: 'processing_timeout', key: 'SUP-112', label: 'Same version, different failure' }
].map(c => ({
  ...c,
  title: 'Overnight sync failed; sales dashboard is out of date',
  report: 'Our overnight sync failed and the sales dashboard hasn’t refreshed. We tried restarting the sync, but it still failed.',
  previousAttempts: ['Restarted the sync; the failure persisted.',
    ...(c.id === 'already_tried' ? ['Ran the connector connection status check on the affected instance. It still reported a failed connection.'] : [])],
  log: readLog(c.id),
  additionalEvidence: c.id === 'conflict' ? [deployment] : []
}));

function workflowInput(c) {
  return {
    ticket: { id: 'ticket', kind: 'Ticket', label: 'Failed overnight sync', text: c.report },
    log: c.log,
    previousAttempts: c.previousAttempts,
    additionalEvidence: c.additionalEvidence,
    catalog: articles
  };
}

module.exports = { cases, workflowInput };
