const marker = '[SYNTHETIC SUPPORT DEMO]';
const attemptedLine = 'Restart already attempted.';
const connectionAttemptedLine = 'Connection status check already attempted.';
const syntheticTicket = {
  id: 'ticket',
  kind: 'Jira ticket',
  label: 'Failed overnight sync',
  text: 'The overnight sync failed. The sales dashboard is out of date. Restart already attempted.'
};
const logs = {
  verified: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'Failed run: connection check needed. Connector version 2.4.1.', version: '2.4.1' },
  missing: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run (version missing)', text: 'Failed run: connection check needed. The connector version was not recorded.', version: null },
  verified_patch: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'Failed run: connection check needed. Connector version 2.4.8.', version: '2.4.8' },
  conflict: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'The failed-run log reports connector version 2.4.1.', version: '2.4.1' },
  no_article: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'Failed run: connection check needed. Connector version 2.5.0.', version: '2.5.0' },
  empty_kb: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'Failed run: connection check needed. Connector version 2.4.1.', version: '2.4.1' },
  already_tried: { id: 'log', kind: 'Mock error log', label: 'Failed overnight run', text: 'Failed run: connection check needed. Connector version 2.4.1.', version: '2.4.1' }
};
const deployment = {
  id: 'deployment',
  kind: 'Mock deployment record',
  label: 'Same connector',
  text: 'The deployment record reports connector version 2.5.0.',
  version: '2.5.0'
};
const articles = [
  { id: 'kb-restart', kind: 'Mock help article', label: 'Restart the sync', versionLine: null, actionId: 'restart', action: 'Restart the sync.' },
  { id: 'kb-24', kind: 'Mock help article', label: 'Check the connection (2.4.x)', versionLine: '2.4', actionId: 'check-connection', action: 'Follow the connector 2.4 guide to check the connection status. After recovery, verify that the sales dashboard refreshed.' }
];
const edgeScenarios = ['verified_patch', 'conflict', 'no_article', 'empty_kb', 'already_tried'];
module.exports = { marker, attemptedLine, connectionAttemptedLine, syntheticTicket, logs, deployment, articles, edgeScenarios };
