import { Agent, Runner, tool, OpenAIProvider, withCustomSpan, withTrace } from '@openai/agents';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import sources from './fixtures/source-files.cjs';
import { workflowInput } from './cases.cjs';
import { runWorkflow } from './workflow.cjs';

const workflowName = 'Support Assistant Demo';
const articleToolName = 'get_version_compatible_articles';
const outputType = z.object({
  blocks: z.array(z.object({
    type: z.enum(['heading', 'paragraph', 'ordered_list', 'bullet_list', 'link', 'source']),
    text: z.string(),
    items: z.array(z.string()),
    source_id: z.string().nullable()
  }))
});

export function createAgentNote({ apiKey, model, tracingEnabled = false, modelProvider = new OpenAIProvider({ apiKey }) }) {
  const instructions = readFileSync(new URL('./support-agent-instructions.md', import.meta.url), 'utf8').trim();
  if (!instructions) throw new Error('demo/support-agent-instructions.md is empty');
  const runner = new Runner({
    modelProvider,
    workflowName,
    tracingDisabled: !tracingEnabled,
    traceIncludeSensitiveData: false
  });
  return async (evidence, candidates, articleCandidates) => {
    const context = evidence.map(({ id, kind, text, version }) => ({ id, kind, text, version }));
    const hasArticles = articleCandidates.length > 0;
    const tools = hasArticles ? [tool({
      name: articleToolName,
      description: 'Read help articles matched to the connector version recorded in the failed-run log.',
      parameters: z.object({}),
      execute: async () => articleCandidates.map(({ id, label, versionLine }) => ({
        id, label, versionLine, articleText: sources.readArticle(id)
      }))
    })] : [];
    const agent = new Agent({
      name: 'Version-aware support assistant',
      model,
      modelSettings: { store: false },
      instructions,
      tools,
      outputType
    });
    const result = await runner.run(agent, JSON.stringify({
      current_evidence: context,
      recent_ticket_candidates: candidates
    }), { maxTurns: 3, signal: AbortSignal.timeout(20000) });
    return result.finalOutput;
  };
}

export function createDemoRecommendation({ apiKey, tracingEnabled, ...agentOptions }) {
  const generateNote = createAgentNote({ apiKey, tracingEnabled, ...agentOptions });
  if (!tracingEnabled) return ticket => runWorkflow(workflowInput(ticket), generateNote);

  return ticket => withTrace(workflowName, async trace => {
    console.log(`OpenAI trace for ${ticket.key}: ${trace.traceId}`);
    return runWorkflow(workflowInput(ticket), generateNote, validate =>
      withCustomSpan(async () => validate(), { data: { name: 'Validate recommendation and resolve sources' } })
    );
  }, { tracingApiKey: apiKey, metadata: { ticket: ticket.key } });
}
