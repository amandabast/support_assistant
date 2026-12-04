import { createRemoteJWKSet, jwtVerify } from 'jose';

const jwks = createRemoteJWKSet(new URL('https://forge.cdn.prod.atlassian-dev.net/.well-known/jwks.json'), { timeoutDuration: 3500 });
const issuer = 'forge/invocation-token';
const endpointKey = 'support-a2a-endpoint';

export function makeVerifier({ appId, cloudId, keys = jwks }) {
  if (!/^ari:cloud:ecosystem::app\/[a-f\d-]{36}$/i.test(appId || '') ||
      !/^[a-f\d-]{36}$/i.test(cloudId || '')) {
    throw new Error('Set FORGE_APP_ID (full ARI) and JIRA_CLOUD_ID before starting.');
  }
  return async header => {
    const bearer = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(header || '');
    if (!bearer) throw new Error('Authorization required');
    const { payload } = await jwtVerify(bearer[1], keys, {
      issuer, audience: appId, requiredClaims: ['exp']
    });
    const app = payload.app;
    const installation = app?.installation?.id || app?.installationId;
    const contexts = app?.installation?.contexts;
    const signedCloud = payload.context?.cloudId;
    const tenantMatches = signedCloud != null
      ? signedCloud === cloudId
      : Array.isArray(contexts) && contexts.some(c => c.cloudId === cloudId);
    if (app?.id !== appId || !tenantMatches || app?.module?.key !== endpointKey ||
        typeof installation !== 'string' || !installation) {
      throw new Error('Wrong application, endpoint, or site');
    }
    return { installation, principal: typeof payload.principal === 'string' ? payload.principal : null };
  };
}
