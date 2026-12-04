const test = require('node:test');
const assert = require('node:assert/strict');
const { makePlan, runWorkflow } = require('../workflow.cjs');
const { cases, workflowInput } = require('../cases.cjs');
const inputFor = id => workflowInput(cases.find(c => c.id === id));
const input = inputFor('verified');
const apiNote = { article_id: 'kb-24', steps: ['Open the affected connector and run its connection status check.'], rationale: 'The failed run is on version 2.4.1 and the 2.4 guide applies. Restart was already tried.', evidence_ids: ['ticket', 'log', 'kb-24'], related_tickets: [] };

test('filters by version without treating an eligible article as relevant', () => {
  const plan = makePlan(input);
  assert.equal(plan.status, 'manual');
  assert.deepEqual(plan.articleCandidates.map(x => x.id), ['kb-24', 'kb-24-timeout', 'kb-24-refresh']);
  assert.deepEqual(plan.evidence.map(x => x.id), ['ticket', 'log']);
  assert.match(plan.nextStep, /manual support review/);
});

test('missing version produces a question and skips OpenAI', async () => {
  let called = false;
  const out = await runWorkflow(inputFor('missing'), async () => { called = true; return apiNote; });
  assert.equal(called, false);
  assert.equal(out.status, 'clarify');
  assert.equal(out.nextStep, 'Can you confirm the installed connector version?');
  assert.ok(!out.evidence.some(x => x.kind === 'Help article'));
});

test('returns the agent’s ordered steps for the selected article', async () => {
  const positives = [
    ['verified', 'kb-24', [
      'Open the affected connector and run its 2.4 connection status check. Record the result without changing configuration or requesting credentials.',
      'After recovery, confirm the sync completed and compare the dashboard data timestamp with the successful run.'
    ]],
    ['processing_timeout', 'kb-24-timeout', [
      'Compare the processing stage and last recorded row count with the last successful run.'
    ]]
  ];
  for (const [id, chosen, steps] of positives) {
    const out = await runWorkflow(inputFor(id), async (evidence, history, candidates) => {
      assert.equal(candidates.length, 3);
      return { ...apiNote, article_id: chosen, steps, evidence_ids: [...evidence.map(e => e.id), chosen] };
    });
    assert.equal(out.status, 'recommend');
    assert.deepEqual(out.steps, steps);
    assert.equal(out.nextStep, undefined);
    assert.equal(out.evidence.at(-1).id, chosen);
  }
});

test('the agent can abstain even when multiple articles match the version', async () => {
  const out = await runWorkflow(input, async () => ({
    ...apiNote, article_id: null, steps: [], evidence_ids: ['ticket', 'log'],
    rationale: 'The evidence does not distinguish the eligible guides.'
  }));
  assert.equal(out.status, 'manual');
  assert.equal(out.label, 'No article selected for this failure');
  assert.equal(out.nextStep, 'Route this ticket to manual support review.');
  assert.equal(out.evidence.length, 2);
});

test('unsupported citation, duplicate IDs, no key and API failure all fall back', async () => {
  for (const generator of [
    undefined,
    async () => ({ ...apiNote, evidence_ids: ['ticket', 'log', 'made-up-doc'] }),
    async () => ({ ...apiNote, evidence_ids: ['ticket', 'log', 'log'] }),
    async () => ({ ...apiNote, article_id: 'kb-restart', evidence_ids: ['ticket', 'log', 'kb-restart'] }),
    async () => ({ ...apiNote, steps: [] }),
    async () => ({ ...apiNote, steps: ['   '] }),
    async () => ({ ...apiNote, article_id: null, evidence_ids: ['ticket', 'log'] }),
    async () => ({ ...apiNote, rationale: 'x'.repeat(300) }),
    async () => { throw new Error('network'); }
  ]) {
    const result = await runWorkflow(input, generator);
    assert.match(result.mode, /^Rules only/);
    assert.equal(result.nextStep, makePlan(input).nextStep);
    assert.equal(result.steps, undefined);
    assert.equal(result.explanation, undefined);
  }
});

test('another patch release selects the same minor-version help article', async () => {
  let calls = 0;
  const result = await runWorkflow(inputFor('verified_patch'), async evidence => {
    calls++;
    assert.match(evidence.find(x => x.id === 'log').text, /2\.4\.8/);
    return { ...apiNote, rationale: 'Version 2.4.8 is covered by the 2.4 article; the ticket records a restart.' };
  });
  assert.equal(calls, 1);
  assert.equal(result.status, 'recommend');
  assert.equal(result.evidence.at(-1).id, 'kb-24');
});

test('conflicting version sources trigger clarification and not a model call', async () => {
  let calls = 0;
  const result = await runWorkflow(inputFor('conflict'), async () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.status, 'clarify');
  assert.match(result.detail, /disagree/);
  assert.equal(result.evidence.at(-1).id, 'deployment');
});

test('no article and no prior resolution stop without a model call', async () => {
  let calls = 0;
  const result = await runWorkflow(inputFor('no_article_no_history'), async () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.status, 'manual');
  assert.equal(result.label, 'No applicable help article found');
  assert.equal(result.nextStep, 'Route this ticket to manual support review.');
  assert.equal(result.historicalLead, undefined);
});

test('a checked historical lead can be surfaced, but the model can abstain', async () => {
  const input = inputFor('no_article');
  const note = {
    article_id: null,
    steps: [],
    rationale: 'There is no applicable article. The previous ticket failed at the same connection stage.',
    evidence_ids: ['ticket', 'log', 'help-search']
  };
  const result = await runWorkflow(input, async () => ({
    ...note, related_tickets: [{ id: 'HIST-203', why: 'Both runs failed before a source connection.' }]
  }));
  assert.equal(result.relatedReviewed, true);
  assert.equal(result.historicalLead.ticketId, 'HIST-203');
  assert.match(result.historicalLead.check, /reported an outage/);
  assert.equal(result.explanation, note.rationale);
  const abstained = await runWorkflow(input, async () => ({ ...note, related_tickets: [] }));
  assert.equal(abstained.relatedReviewed, true);
  assert.equal(abstained.historicalLead, undefined);
  assert.match(abstained.nextStep, /manual support review/);
  for (const changed of [
    { ...input, log: { ...input.log, stage: 'processing' } },
    { ...input, attemptedActions: [...input.attemptedActions, 'check-source-status'] }
  ]) {
    const out = await runWorkflow(changed);
    assert.equal(out.historicalLead, undefined);
  }
});

test('an already-tried action is excluded and cannot be selected', async () => {
  const result = await runWorkflow(inputFor('already_tried'), async (evidence, history, candidates) => {
    assert.deepEqual(candidates.map(candidate => candidate.id), ['kb-24-timeout', 'kb-24-refresh']);
    return apiNote; // Tries to force the filtered-out connection article.
  });
  assert.match(result.mode, /^Rules only/);
  assert.equal(result.status, 'manual');
  assert.doesNotMatch(result.nextStep, /check the connection status/);
});

test('model cannot return tickets outside the filtered candidates, and may abstain', async () => {
  const fallback = await runWorkflow(input, async () => ({
    ...apiNote, related_tickets: [{ id: 'HIST-203', why: 'The keywords match, but not the version.' }]
  }));
  assert.match(fallback.mode, /^Rules only/);
  assert.ok(!fallback.relatedReviewed);
  assert.deepEqual(fallback.relatedTickets.map(t => t.id).sort(), ['HIST-201', 'HIST-207']);
  const abstained = await runWorkflow(input, async () => apiNote);
  assert.equal(abstained.relatedReviewed, true);
  assert.deepEqual(abstained.relatedTickets, []);
});


test('the history adds ten completed records while unrelated and old cases stay out', async () => {
  const { tickets } = require('../fixtures/completed-tickets.json');
  assert.equal(tickets.filter(t => t.status === 'Completed').length, 15);
  assert.equal(new Set(tickets.map(t => t.id)).size, tickets.length);
  const out = await runWorkflow(input);
  assert.equal(out.candidateTickets.length, 8);
  assert.ok(out.candidateTickets.some(t => t.id === 'HIST-211'));
  assert.ok(out.candidateTickets.every(t => !['HIST-204', 'HIST-205', 'HIST-206', 'HIST-215', 'HIST-216'].includes(t.id)));
  const history = await runWorkflow(inputFor('no_article'));
  assert.deepEqual(history.candidateTickets.map(t => t.id).sort(), ['HIST-203', 'HIST-213', 'HIST-214']);
  assert.equal(history.historicalLead.ticketId, 'HIST-203');
});
