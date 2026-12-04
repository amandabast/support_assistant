const syntheticTicket = {
  id: 'ticket',
  kind: 'Mock ticket',
  label: 'Failed overnight sync'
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
module.exports = { syntheticTicket, deployment, articles };
