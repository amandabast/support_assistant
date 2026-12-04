import { Agent, Runner, tool, OpenAIProvider } from '@openai/agents';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import sources from './fixtures/source-files.cjs';

const articleToolName = 'get_approved_help_article';
const outputType = z.object({
  rationale: z.string(),
  evidence_ids: z.array(z.string()),
  related_tickets: z.array(z.object({ id: z.string(), why: z.string() }))
});

export function createAgentNote({ apiKey, model, modelProvider = new OpenAIProvider({ apiKey }) }) {
  const instructions = readFileSync(new URL('./support-agent-instructions.md', import.meta.url), 'utf8').trim();
  if (!instructions) throw new Error('demo/support-agent-instructions.md is empty');
  const runner = new Runner({ modelProvider, tracingDisabled: true, traceIncludeSensitiveData: false });
  return async (evidence, candidates) => {
    const article = evidence.find(item => item.kind === 'Mock help article');
    const context = evidence.filter(item => item !== article).map(({ id, kind, text }) => ({ id, kind, text }));
    if (!article || context.length !== 2) throw new Error('Expected one approved article and two supporting records');

    let calls = 0;
    const getArticle = tool({
      name: articleToolName,
      description: 'Read the one troubleshooting article that application rules approved for this ticket.',
      parameters: z.object({}),
      execute: async () => {
        calls++;
        return { id: article.id, label: article.label, versionLine: article.versionLine, approvedAction: article.action, articleText: sources.readArticle(article.id) };
      }
    });
    const agent = new Agent({
      name: 'Version-aware support assistant',
      model,
      modelSettings: { toolChoice: articleToolName, store: false },
      instructions,
      tools: [getArticle],
      outputType
    });
    const result = await runner.run(agent, JSON.stringify({ current_ticket_and_log: context, recent_completed_ticket_candidates: candidates }), { maxTurns: 3, signal: AbortSignal.timeout(20000) });
    const usedTool = result.newItems.some(item =>
      item.type === 'tool_call_item' && item.rawItem.name === articleToolName
    );
    if (calls !== 1 || !usedTool || !result.finalOutput) throw new Error('Expected one approved article lookup and structured output');
    return { ...result.finalOutput, toolUsed: articleToolName };
  };
}
