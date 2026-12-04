const { readDemoContext, runWorkflow } = require('./workflow.cjs');
const { makeOpenAINote } = require('./openai.cjs');

function createSuggest({ env, readIssue, fetch, report = () => {} }) {
  return async ({ context }) => {
    // Ignore client payload. The issue and its site come from the Forge invocation context.
    const demo = readDemoContext(context?.extension, env);
    if (!demo) return {
      status: 'setup', label: 'Not a configured demo ticket',
      detail: 'Set the demo issue keys in Forge. For optional cases, also check DEMO_EDGE_ISSUES. No ticket data was sent to OpenAI.'
    };
    let response, issue;
    try {
      response = await readIssue(demo.id);
      if (response.ok) issue = await response.json();
    } catch {
      return { status: 'error', label: 'Could not read this ticket', detail: 'Authorize the Forge app and check your access to the Jira ticket.' };
    }
    if (!response.ok) return {
      status: 'error', label: 'Could not read this ticket',
      detail: 'Jira returned HTTP ' + response.status + '. Check the issue and your Jira permissions.'
    };
    if (issue?.key !== demo.key) return { status: 'error', label: 'Ticket changed', detail: 'Refresh the ticket and try again.' };
    const key = env.OPENAI_API_KEY;
    const generator = key ? makeOpenAINote({ fetch, key, model: env.OPENAI_MODEL || undefined }) : null;
    const out = await runWorkflow({ description: issue.fields?.description, scenario: demo.scenario }, generator);
    if (out.mode === 'Rules only · AI note unavailable') report('openai_rationale_unavailable');
    return { issueKey: demo.key, ...out };
  };
}
module.exports = { createSuggest };
