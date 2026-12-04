import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { OpenAIProvider } from '@openai/agents';
import { createAgentNote } from '../agent.mjs';
import { cases, workflowInput } from '../cases.cjs';
import workflow from '../workflow.cjs';
import related from '../related-tickets.cjs';

test('actual SDK Runner makes a read-only tool call before accepting a structured explanation', async t => {
  const received = [];
  const answer = { article_id: 'kb-24', steps: ['Open the affected connector and run its 2.4 connection status check.'], rationale: 'The log version matches the approved 2.4.x article; restarting was already tried.', evidence_ids: ['ticket', 'log', 'kb-24'], related_tickets: [{ id: 'HIST-201', why: 'Neither run could connect before processing.' }] };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    received.push({ method: req.method, path: req.url, body });
    const first = received.length === 1;
    const output = first ? [{
      type: 'function_call', id: 'fc_mock', call_id: 'call_mock',
      name: 'get_version_compatible_articles', arguments: '{}', status: 'completed'
    }] : [{
      type: 'message', id: 'msg_mock', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: JSON.stringify(answer), annotations: [] }]
    }];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'resp_mock_' + received.length, object: 'response', status: 'completed',
      model: 'gpt-4.1-mini-2025-04-14', output,
      usage: { input_tokens: 20, output_tokens: 20, total_tokens: 40 }
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const provider = new OpenAIProvider({ apiKey: 'local-test-only', baseURL: 'http://127.0.0.1:' + server.address().port + '/v1' });
  const generate = createAgentNote({ model: 'gpt-4.1-mini-2025-04-14', modelProvider: provider });
  const input = workflowInput(cases[0]);
  const plan = workflow.makePlan(input);
  const result = await generate(plan.evidence, related.findCandidates(input), plan.articleCandidates);

  assert.equal(received.length, 2);
  assert.equal(received[0].path, '/v1/responses');
  assert.equal(received[0].body.store, false);
  const instructions = readFileSync(new URL('../support-agent-instructions.md', import.meta.url), 'utf8').trim();
  assert.ok(instructions.length > 0);
  assert.equal(received[0].body.instructions, instructions);
  assert.equal(received[0].body.tool_choice.name, 'get_version_compatible_articles');
  const request = JSON.stringify(received[0].body.input);
  assert.doesNotMatch(request, /kb-24|HIST-20[3-6]|HIST-21[3-6]/);
  assert.deepEqual([...new Set(request.match(/HIST-\d+/g))].sort(),
    ['HIST-201', 'HIST-202', 'HIST-207', 'HIST-208', 'HIST-209', 'HIST-210', 'HIST-211', 'HIST-212']);
  const callOutput = received[1].body.input.find(i => i.type === 'function_call_output');
  assert.match(JSON.stringify(received[0].body.input), /connector_version=2\.4\.1/);
  assert.match(JSON.stringify(callOutput), /kb-24/);
  assert.match(JSON.stringify(callOutput), /How to troubleshoot/);
  assert.match(JSON.stringify(callOutput), /kb-24-timeout/);
  assert.match(JSON.stringify(callOutput), /kb-24-refresh/);
  assert.doesNotMatch(JSON.stringify(callOutput), /kb-restart/);
  assert.equal(result.article_id, 'kb-24');
  assert.deepEqual(result.steps, answer.steps);
  assert.match(JSON.stringify(callOutput), /without changing the configuration/);
  assert.deepEqual(result.evidence_ids, answer.evidence_ids);
  assert.equal(result.rationale, answer.rationale);
  assert.deepEqual(result.related_tickets, answer.related_tickets);
});

test('historical explanation sees the completed resolution and does not call an article tool', async t => {
  let received;
  const answer = {
    article_id: null,
    steps: [],
    rationale: 'No approved article applies. The previous ticket also failed at the source connection stage.',
    evidence_ids: ['ticket', 'log', 'help-search'],
    related_tickets: [{ id: 'HIST-203', why: 'Both failed to connect before processing.' }]
  };
  const endpoint = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    received = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      id: 'resp_history', object: 'response', status: 'completed', model: 'gpt-4.1-mini-2025-04-14',
      output: [{ type: 'message', id: 'msg_history', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(answer), annotations: [] }] }],
      usage: { input_tokens: 20, output_tokens: 20, total_tokens: 40 }
    }));
  });
  endpoint.listen(0, '127.0.0.1');
  await once(endpoint, 'listening');
  t.after(() => endpoint.close());
  const provider = new OpenAIProvider({ apiKey: 'local-test-only', baseURL: 'http://127.0.0.1:' + endpoint.address().port + '/v1' });
  const input = workflowInput(cases.find(c => c.id === 'no_article'));
  const result = await workflow.runWorkflow(input, createAgentNote({
    model: 'gpt-4.1-mini-2025-04-14', modelProvider: provider
  }));
  assert.equal(received.tools?.length ?? 0, 0);
  assert.match(JSON.stringify(received.input), /source outage/);
  assert.equal(result.relatedReviewed, true);
  assert.equal(result.historicalLead.ticketId, 'HIST-203');
});
