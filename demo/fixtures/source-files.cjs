const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const logNames = new Set(['verified', 'no_article', 'missing', 'verified_patch', 'conflict', 'empty_kb', 'already_tried', 'no_article_no_history', 'processing_timeout']);
const articleNames = new Set(['kb-restart', 'kb-24', 'kb-24-timeout', 'kb-24-refresh']);

function readLog(scenario) {
  if (!logNames.has(scenario)) throw new Error('Unknown mock log');
  const filename = scenario + '.log';
  const text = readFileSync(join(__dirname, 'logs', filename), 'utf8').trim();
  const fields = [...text.matchAll(/^connector_version=(.*)$/gm)];
  const value = fields[0]?.[1].trim();
  const version = fields.length === 1 && /^\d+\.\d+\.\d+$/.test(value) ? value : null;
  const stage = /^stage=(.*)$/m.exec(text)?.[1];
  const message = /^message=(.*)$/m.exec(text)?.[1];
  const versionNote = version ? `Connector version ${version}.` : 'Connector version not recorded.';
  return {
    id: 'log', kind: 'Mock error log', label: 'Failed overnight run', filename, text, version, stage,
    excerpt: [message, versionNote].filter(Boolean).join(' ')
  };
}

function readArticle(id) {
  if (!articleNames.has(id)) throw new Error('Unknown mock help article');
  return readFileSync(join(__dirname, 'kb', id + '.md'), 'utf8').trim();
}

module.exports = { readLog, readArticle };
