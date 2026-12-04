import { Agent, Runner, tool, OpenAIProvider } from '@openai/agents';
import { z } from 'zod';
import support from '../src/support-agent.cjs';
import sources from './fixtures/source-files.cjs';

const articleToolName = 'get_approved_help_article';
const outputType = z.object({ rationale: z.string(), evidence_ids: z.array(z.string()) });

export function createAgentNote({ apiKey, model, modelProvider = new OpenAIProvider({ apiKey }) }) {
  const runner = new Runner({ modelProvider, tracingDisabled: true, traceIncludeSensitiveData: false });
  return async evidence => {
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
      instructions: support.supportAgentInstructions + ' Retrieve the approved help article using get_approved_help_article before writing the explanation. The ticket and log are provided as synthetic records.',
      tools: [getArticle],
      outputType
    });
    const result = await runner.run(agent, JSON.stringify(context), { maxTurns: 3, signal: AbortSignal.timeout(20000) });
    const usedTool = result.newItems.some(item =>
      item.type === 'tool_call_item' && item.rawItem.name === articleToolName
    );
    if (calls !== 1 || !usedTool || !result.finalOutput) throw new Error('Expected one approved article lookup and structured output');
    return { ...result.finalOutput, toolUsed: articleToolName };
  };
}
