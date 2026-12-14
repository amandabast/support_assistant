import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { getGlobalTraceProvider, OpenAIProvider } from '@openai/agents';
import { createAgentNote, createDemoRecommendation } from '../agent.mjs';
import { cases, workflowInput } from '../cases.cjs';
import workflow from '../workflow.cjs';
import related from '../related-tickets.cjs';

test('the SDK provides a read-only article tool the agent can choose to call', async t => {
  const received = [];
  const answer = { blocks: [
    { type: 'paragraph', text: 'Open the affected connector and run its 2.4 connection status check.', source_id: null, items: [] },
    { type: 'source', text: 'Connector 2.4 guide', source_id: 'kb-24', items: [] }
  ] };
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
  const input = workflowInput(cases.find(entry => entry.key === 'SUP-110'));
  const plan = workflow.makePlan(input);
  const result = await generate(plan.evidence, related.findCandidates(input), plan.articleCandidates);

  assert.equal(received.length, 2);
  assert.equal(received[0].path, '/v1/responses');
  assert.equal(received[0].body.store, false);
  const instructions = readFileSync(new URL('../support-agent-instructions.md', import.meta.url), 'utf8').trim();
  assert.ok(instructions.length > 0);
  assert.equal(received[0].body.instructions, instructions);
  assert.ok(!received[0].body.tool_choice || received[0].body.tool_choice === 'auto');
  const request = JSON.stringify(received[0].body.input);
  assert.match(request, /Ran the connector connection status check/);
  assert.doesNotMatch(request, /kb-24|HIST-204|HIST-206|HIST-216/);
  assert.deepEqual([...new Set(request.match(/HIST-\d+/g))].sort(),
    ['HIST-201', 'HIST-202', 'HIST-203', 'HIST-205', 'HIST-207', 'HIST-208', 'HIST-209', 'HIST-210', 'HIST-211', 'HIST-212', 'HIST-213', 'HIST-214', 'HIST-215']);
  const callOutput = received[1].body.input.find(i => i.type === 'function_call_output');
  assert.match(JSON.stringify(received[0].body.input), /connector_version=2\.4\.1/);
  assert.match(JSON.stringify(callOutput), /kb-24/);
  assert.match(JSON.stringify(callOutput), /How to troubleshoot/);
  assert.match(JSON.stringify(callOutput), /kb-24-timeout/);
  assert.match(JSON.stringify(callOutput), /kb-24-refresh/);
  assert.doesNotMatch(JSON.stringify(callOutput), /kb-restart/);
  assert.deepEqual(result, answer);
  assert.match(JSON.stringify(callOutput), /without changing the configuration/);
});

test('historical explanation sees the completed resolution and does not call an article tool', async t => {
  let received;
  const answer = { blocks: [
    { type: 'paragraph', text: 'Compare source status history with the failed run time.', source_id: null, items: [] },
    { type: 'link', text: 'Open HIST-203', source_id: 'HIST-203', items: [] },
    { type: 'source', text: 'Prior resolution', source_id: 'HIST-203', items: [] }
  ] };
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
  assert.equal(result.blocks[0].text, answer.blocks[0].text);
  assert.equal(result.blocks[1].href, '/tickets/HIST-203');
  assert.match(result.blocks[2].sourceText, /source outage/);
});

test('an invalid recommendation records a failed validation span in its ticket trace', async t => {
  const exported = [];
  let modelCalls = 0;
  t.mock.method(globalThis, 'fetch', async (request, options) => {
    const url = new URL(request instanceof Request ? request.url : request);
    if (url.pathname === '/v1/traces/ingest') {
      exported.push(...JSON.parse(options.body).data);
      return new Response(null, { status: 204 });
    }
    assert.equal(url.pathname, '/v1/responses');
    const output = modelCalls++ === 0 ? [{
      type: 'function_call', id: 'fc_trace', call_id: 'call_trace',
      name: 'get_version_compatible_articles', arguments: '{}', status: 'completed'
    }] : [{
      type: 'message', id: 'msg_trace', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: '{"blocks":[]}', annotations: [] }]
    }];
    return Response.json({
      id: 'resp_trace_' + modelCalls, object: 'response', status: 'completed',
      model: 'gpt-4.1-mini-2025-04-14', output
    });
  });
  const ticket = cases.find(c => c.key === 'SUP-112');
  const recommend = createDemoRecommendation({
    apiKey: 'test-key', model: 'gpt-4.1-mini-2025-04-14', tracingEnabled: true
  });
  await assert.rejects(recommend(ticket), /valid sourced recommendation/);
  await getGlobalTraceProvider().forceFlush();

  assert.equal(modelCalls, 2);
  const traces = exported.filter(item => item.object === 'trace');
  assert.equal(traces.length, 1);
  assert.equal(traces[0].metadata.ticket, ticket.key);
  const spans = exported.filter(item => item.object === 'trace.span');
  assert.ok(spans.every(span => span.trace_id === traces[0].id));
  const articleLookup = spans.find(span => span.span_data.name === 'get_version_compatible_articles');
  assert.equal(articleLookup.span_data.input, '');
  assert.equal(articleLookup.span_data.output, '');
  const validation = spans.find(span => span.span_data.name === 'Validate recommendation and resolve sources');
  assert.match(validation.error.message, /valid sourced recommendation/);
});
