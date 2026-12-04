const { marker, attemptedLine, connectionAttemptedLine, deployment, articles } = require('../src/fixtures.cjs');

const { readLog } = require('./fixtures/source-files.cjs');

const cases = [
  { id: 'verified', key: 'SUP-104', label: 'Verified version', expected: 'Recommend the approved next step' },
  { id: 'no_article', key: 'SUP-105', label: 'No compatible article', expected: 'Stop and route to manual review' },
  { id: 'missing', key: 'SUP-106', label: 'Version missing', expected: 'Ask for the installed version' },
  { id: 'verified_patch', key: 'SUP-107', label: 'Compatible patch release', expected: 'Recommend the same 2.4.x guidance' },
  { id: 'conflict', key: 'SUP-108', label: 'Conflicting version evidence', expected: 'Ask for the installed version' },
  { id: 'empty_kb', key: 'SUP-109', label: 'Empty help search', expected: 'Stop and route to manual review' },
  { id: 'already_tried', key: 'SUP-110', label: 'Approved step already tried', expected: 'Avoid repeating the same step' }
].map(c => ({
  ...c,
  title: 'Overnight sync failed; sales dashboard is out of date',
  report: 'Our overnight sync failed and the sales dashboard hasn’t refreshed. We tried restarting the sync, but it still failed.',
  previousAttempts: ['Restarted the sync; the failure persisted.',
    ...(c.id === 'already_tried' ? ['Checked the connector’s connection status.'] : [])],
  log: readLog(c.id),
  additionalEvidence: c.id === 'conflict' ? [deployment] : [],
  catalog: c.id === 'empty_kb' ? [] : articles
}));

function workflowInput(c) {
  return {
    scenario: c.id,
    log: c.log,
    description: [marker, c.report, attemptedLine,
      ...(c.id === 'already_tried' ? [connectionAttemptedLine] : [])].join('\n'),
    catalog: c.catalog
  };
}

module.exports = { cases, workflowInput };
