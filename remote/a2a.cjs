const { randomUUID } = require('node:crypto');
const { readDemoContext, runWorkflow } = require('../src/workflow.cjs');

const WORKING = 'TASK_STATE_WORKING';
const DONE = 'TASK_STATE_COMPLETED';
const CANCELED = 'TASK_STATE_CANCELED';
const FAILED = 'TASK_STATE_FAILED';
const triggers = new Set(['ISSUE_COMMENT_MENTION', 'ISSUE_ASSIGNMENT']);
const isText = value => typeof value === 'string' && value.length > 0 && value.length <= 200;

function makeTaskStatus(task, state, text, now) {
  return {
    state, timestamp: new Date(now()).toISOString(),
    message: {
      role: 'ROLE_AGENT', parts: [{ text }],
      messageId: randomUUID(), taskId: task.id, contextId: task.contextId
    }
  };
}

function rpcError(id, code, message, reason, taskId) {
  const error = { code, message };
  if (reason) error.data = [{
    '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
    reason, domain: 'a2a-protocol.org',
    ...(taskId ? { metadata: { taskId } } : {})
  }];
  return { jsonrpc: '2.0', id, error };
}

function formatResult(issueKey, result) {
  const evidence = (result.evidence ?? []).map(e => '- ' + e.kind + ': ' + e.label + '. ' + e.text);
  return [
    '**' + issueKey + ' · ' + result.label + '**',
    result.action, result.detail, result.mode,
    result.modelRationale && 'AI note for agent review: ' + result.modelRationale,
    evidence.length ? '**Evidence (synthetic demo)**\n' + evidence.join('\n') : null,
    'Review before replying to the customer.'
  ].filter(Boolean).join('\n\n');
}

function createDispatcher({ env, generator, now = Date.now, defer = setImmediate, ttlMs = 60 * 60 * 1000, maxTasks = 200 }) {
  const tasks = new Map();
  const byMessage = new Map();
  const visible = (task, caller) => task && task.installation === caller.installation &&
    (!caller.principal || !task.principal || task.principal === caller.principal);
  function sweep() {
    const cutoff = now();
    for (const [id, task] of tasks) if (task.expiresAt <= cutoff) {
      task.abort.abort();
      tasks.delete(id);
      byMessage.delete(task.retryKey);
    }
  }
  const view = task => ({ id: task.id, contextId: task.contextId, status: task.status });
  const success = (id, result) => ({ jsonrpc: '2.0', id, result });

  return function dispatch(req, caller) {
    sweep();
    const requestId = typeof req?.id === 'string' || typeof req?.id === 'number' ? req.id : null;
    if (req?.jsonrpc !== '2.0' || requestId === null || typeof req?.method !== 'string') {
      return rpcError(requestId, -32600, 'Invalid request');
    }

    if (req.method === 'GetTask' || req.method === 'CancelTask') {
      const id = req.params?.id;
      if (!isText(id)) return rpcError(requestId, -32602, 'A task ID is required');
      const task = tasks.get(id);
      const found = visible(task, caller);
      if (req.method === 'GetTask') return found
        ? success(requestId, view(task))
        : rpcError(requestId, -32001, 'Task not found', 'TASK_NOT_FOUND', id);
      if (!found || (task.status.state !== WORKING && task.status.state !== CANCELED)) {
        return rpcError(requestId, -32002, 'Task not cancelable', 'TASK_NOT_CANCELABLE', id);
      }
      if (task.status.state !== CANCELED) {
        task.abort.abort();
        task.status = makeTaskStatus(task, CANCELED, 'The troubleshooting task was canceled.', now);
      }
      return success(requestId, view(task));
    }

    if (req.method !== 'SendMessage') return rpcError(requestId, -32601, 'Method not found');
    const message = req.params?.message;
    if (message?.role !== 'ROLE_USER' || !isText(message.messageId) || !Array.isArray(message.parts)) {
      return rpcError(requestId, -32602, 'A user message with an ID and parts is required');
    }
    const data = message.parts.find(part => part && Object.hasOwn(part, 'data'))?.data;
    const issue = data?.issue;
    const key = issue?.fields?.key;
    const principal = caller.principal || (isText(data?.userAccountId) ? data.userAccountId : null);
    const retryKey = JSON.stringify([caller.installation, principal, message.messageId]);
    const existing = tasks.get(byMessage.get(retryKey));
    if (existing) return success(requestId, { task: view(existing) });
    if (tasks.size >= maxTasks) return rpcError(requestId, -32603, 'Demo task capacity reached. Try again later.');

    // A Jira mention or assignment creates a new context; this demo is one-shot per issue invocation.
    const task = { id: randomUUID(), contextId: randomUUID(), installation: caller.installation,
      principal, retryKey, expiresAt: now() + ttlMs, abort: new AbortController() };
    task.status = makeTaskStatus(task, WORKING, 'Checking the ticket and version evidence.', now);
    tasks.set(task.id, task);
    byMessage.set(retryKey, task.id);

    const demo = triggers.has(data?.invocationType)
      ? readDemoContext({ issue: { id: issue?.id, key } }, env)
      : null;
    const description = typeof issue?.fields?.description === 'string' ? issue.fields.description : '';
    defer(async () => {
      if (task.abort.signal.aborted) return;
      try {
        const text = demo
          ? formatResult(demo.key, await runWorkflow({ description, scenario: demo.scenario },
            generator ? evidence => generator(evidence, task.abort.signal) : null))
          : 'This demo only runs on configured synthetic Jira issues. @mention or assign it on one of those issues.';
        if (!task.abort.signal.aborted) task.status = makeTaskStatus(task, DONE, text, now);
      } catch {
        if (!task.abort.signal.aborted) task.status = makeTaskStatus(task, FAILED, 'The demo could not finish. Review the ticket manually.', now);
      }
    });
    return success(requestId, { task: view(task) });
  };
}

module.exports = { createDispatcher, rpcError };
