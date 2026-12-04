const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const logNames = new Set(['verified', 'no_article', 'missing', 'verified_patch', 'conflict', 'empty_kb', 'already_tried', 'no_article_no_history', 'processing_timeout']);
const articles = [
  { id: 'kb-restart', label: 'Restart the sync', versionLine: null, actionId: 'restart' },
  { id: 'kb-24', label: 'Check the connection (2.4.x)', versionLine: '2.4', actionId: 'check-connection' },
  { id: 'kb-24-timeout', label: 'Check where row processing timed out (2.4.x)', versionLine: '2.4', actionId: 'inspect-processing-progress' },
  { id: 'kb-24-refresh', label: 'Check the dashboard refresh after a successful sync (2.4.x)', versionLine: '2.4', actionId: 'inspect-refresh-time' }
];

function readLog(scenario) {
  if (!logNames.has(scenario)) throw new Error('Unknown log');
  const filename = scenario + '.log';
  const text = readFileSync(join(__dirname, 'logs', filename), 'utf8').trim();
  const fields = [...text.matchAll(/^connector_version=(.*)$/gm)];
  const value = fields[0]?.[1].trim();
  const version = fields.length === 1 && /^\d+\.\d+\.\d+$/.test(value) ? value : null;
  const stage = /^stage=(.*)$/m.exec(text)?.[1];
  const message = /^message=(.*)$/m.exec(text)?.[1];
  const versionNote = version ? `Connector version ${version}.` : 'Connector version not recorded.';
  return {
    id: 'log', kind: 'Failed-run log', label: 'Failed overnight run', filename, text, version, stage,
    excerpt: [message, versionNote].filter(Boolean).join(' ')
  };
}

function readArticle(id) {
  if (!articles.some(article => article.id === id)) throw new Error('Unknown help article');
  return readFileSync(join(__dirname, 'kb', id + '.md'), 'utf8').trim();
}

module.exports = { articles, readLog, readArticle };
