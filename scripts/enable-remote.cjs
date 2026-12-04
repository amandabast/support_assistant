const { readFileSync, writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

const identity = '  rovo:agentConnector:\n';
const connector = `  rovo:agentConnector:
    - key: version-aware-support-agent
      name: Troubleshooting Assistant
      description: Suggest an evidence-backed next step on synthetic sync tickets.
      productContexts:
        - jira
      protocols:
        agent2Agent:
          version: "1.0"
          jsonRpcTransport:
            endpoint: support-a2a-endpoint
            streaming: false
  endpoint:
    - key: support-a2a-endpoint
      remote: support-a2a-remote
      route:
        path: /a2a/json-rpc
`;

function enable(source, url) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || u.pathname !== '/' || u.username || u.password || u.search || u.hash) {
    throw new Error('Provide the HTTPS origin only, e.g. https://your-service.host.');
  }
  const remote = `remotes:
  - key: support-a2a-remote
    baseUrl: ${JSON.stringify(u.origin)}
    operations:
      - compute
`;
  if (source.includes(identity)) {
    const old = /^    baseUrl: .+$/gm;
    if (!source.includes('key: support-a2a-remote') || [...source.matchAll(old)].length !== 1) {
      throw new Error('Conflicting Forge Remote block; review manifest.yml manually.');
    }
    return source.replace(old, () => '    baseUrl: ' + JSON.stringify(u.origin));
  }
  if (!/^modules:\s*$/m.test(source) || /^remotes:\s*$/m.test(source) || /^  endpoint:\s*$/m.test(source)) {
    throw new Error('Conflicting manifest layout; review manifest.yml manually.');
  }
  return source.replace(/^modules:$/m, 'modules:\n' + connector.trimEnd()).trimEnd() + '\n' + remote;
}

if (require.main === module) {
  try {
    if (!process.argv[2]) throw new Error('Usage: node scripts/enable-remote.cjs https://your-service.host');
    const path = resolve(__dirname, '../manifest.yml');
    const source = readFileSync(path, 'utf8');
    const next = enable(source, process.argv[2]);
    if (source !== next) writeFileSync(path, next);
    console.log('Remote Agent enabled in manifest.yml. Review the diff before deploying.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { enable };
