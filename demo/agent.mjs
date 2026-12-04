import { Agent, Runner, tool, OpenAIProvider } from '@openai/agents';
import { z } from 'zod';
import { readFileSync } from 'node:fs';
import sources from './fixtures/source-files.cjs';

const articleToolName = 'get_version_compatible_articles';
const outputType = z.object({
  article_id: z.string().nullable(),
  rationale: z.string(),
  evidence_ids: z.array(z.string()),
  related_tickets: z.array(z.object({ id: z.string(), why: z.string() }))
});

export function createAgentNote({ apiKey, model, modelProvider = new OpenAIProvider({ apiKey }) }) {
  const instructions = readFileSync(new URL('./support-agent-instructions.md', import.meta.url), 'utf8').trim();
  if (!instructions) throw new Error('demo/support-agent-instructions.md is empty');
  const runner = new Runner({ modelProvider, tracingDisabled: true, traceIncludeSensitiveData: false });
  return async (evidence, candidates, articleCandidates) => {
    const context = evidence.map(({ id, kind, text }) => ({ id, kind, text }));
    const hasArticles = articleCandidates.length > 0;
    let calls = 0;
    const tools = hasArticles ? [tool({
      name: articleToolName,
      description: 'Read the full text of the version-compatible troubleshooting articles whose steps have not been tried.',
      parameters: z.object({}),
      execute: async () => {
        calls++;
        return articleCandidates.map(({ id, label, versionLine, action }) => ({
          id, label, versionLine, documentedAction: action, articleText: sources.readArticle(id)
        }));
      }
    })] : [];
    const agent = new Agent({
      name: 'Version-aware support assistant',
      model,
      modelSettings: { store: false, ...(hasArticles ? { toolChoice: articleToolName } : {}) },
      instructions,
      tools,
      outputType
    });
    const result = await runner.run(agent, JSON.stringify({ current_evidence: context, recent_completed_ticket_candidates: candidates }), { maxTurns: 3, signal: AbortSignal.timeout(20000) });
    const usedTool = result.newItems.some(item =>
      item.type === 'tool_call_item' && item.rawItem.name === articleToolName
    );
    if (!result.finalOutput || (hasArticles && (calls !== 1 || !usedTool))) {
      throw new Error('Expected a structured response grounded in the supplied evidence');
    }
    return { ...result.finalOutput, ...(usedTool ? { toolUsed: articleToolName } : {}) };
  };
}
