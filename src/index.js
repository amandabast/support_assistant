import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import support from './resolver.cjs';

const resolver = new Resolver();
resolver.define('suggest', support.createSuggest({
  env: process.env,
  readIssue: issueId => api.asUser().requestJira(route`/rest/api/3/issue/${issueId}?fields=description`),
  fetch: (...args) => api.fetch(...args),
  report: code => console.warn(code)
}));

export const handler = resolver.getDefinitions();
