# Local support desk demo

Run from the repo root with Node 22+:

```bash
npm ci --prefix demo
npm --prefix demo start
```

Open http://127.0.0.1:3000. Add your own project key to **demo/.env** locally:

```dotenv
OPENAI_API_KEY=YOUR_KEY_HERE
```

The .env file is ignored by Git and not served by the app. Restart after editing it. The HTTP server binds to 127.0.0.1, accepts only prewritten fixture IDs from the browser, does not store tickets, and has no Jira or Confluence integration. SDK tracing is disabled for this demo.

## Quick checks

| What you see | What it means |
| --- | --- |
| Rules-only rehearsal | No OpenAI key is configured. You can still check all rules and UI behavior. |
| Agents SDK · live explanation | The SDK returned a valid explanation after actually using the approved article tool. |
| Rules only · AI note unavailable | The key may be invalid, the model unavailable, or the API output did not validate. Check your API project/key and optional model override. The deterministic result stays visible. |
| Rules check | Expected for missing/conflicted version, missing documents, or an already-attempted step. No model call. |

Use **SUP-104 → SUP-105** in the recording. **SUP-106** is the version-clarification case. A patch-version match, conflicting version, empty KB search, and already-tried action are also available.

## Implementation

`public/` holds the simulated ticket view. `server.cjs` handles the **Suggest next step** request. `cases.cjs` maps synthetic tickets to the shared policy in `../src/workflow.cjs`. If the policy finds one approved action, `agent.mjs` runs the existing [support instructions](../src/support-agent.cjs) through the OpenAI Agents SDK. The tool can only retrieve the article that code approved; it cannot write to a ticket or choose an incompatible article. The visible tool marker is derived from the run's actual tool call. The browser renders the approved action and the separately validated explanation.

```bash
npm test
npm --prefix demo test
```

The demo tests use localhost HTTP and a fake OpenAI Responses endpoint to exercise the real SDK tool loop without an API key. A live test still requires your own key.
