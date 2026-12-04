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

The .env file is ignored by Git and not served by the app. Restart after editing it. The HTTP server binds to 127.0.0.1, accepts only prewritten fixture IDs from the browser, does not store tickets, and does not connect to external ticketing or documentation tools. SDK tracing is disabled for this demo.

## Quick checks

| What you see | What it means |
| --- | --- |
| Rules-only rehearsal | No OpenAI key is configured. You can still check all rules and UI behavior. |
| Agents SDK · live explanation | The SDK returned a valid explanation after actually using the approved article tool. |
| Rules only · AI note unavailable | The key may be invalid, the model unavailable, or the API output did not validate. Check your API project/key and optional model override. The deterministic result stays visible. |
| Rules check | Expected for missing/conflicted version, missing documents, or an already-attempted step. No model call. |

## Synthetic data sources

- [Failed-run logs](fixtures/logs/) are separate text files. The demo reads the version from the actual log field, and the ticket shows the full log.
- [Troubleshooting articles](fixtures/kb/) are local demo equivalents of the sandbox knowledge base. Expand an article under **Help search** to inspect it. The SDK tool reads the complete approved article from the local file.
- The search results deliberately have no article tagged for 2.5.x. General restart guidance is not a match. All source reads are local.
- [Completed support tickets](fixtures/completed-tickets.json) use a fixed demo date, December 4, 2026. Code limits candidates to the last 30 days, an exact connector version, and at least two shared failure keywords. On an eligible SDK run, the agent compares symptoms and selects up to two meaningful matches; rules-only and manual-review results show keyword matches as context only.

## Recording guide

Start with: “This is a simulated ticketing workspace. The technician gets one next step, the evidence for it, and a clear explanation when the evidence isn’t enough.”

1. **SUP-104: Show the next step and its evidence.** Click **Suggest next step**. Point to the ticket’s failed restart, the log’s version **2.4.1**, and the approved **2.4.x** help article. The next step is to check the connection, then verify the dashboard refreshed after recovery. With a live key, confirm the panel shows **Agents SDK · live explanation** and **Used tool: Get approved help article**. Expand **HIST-201** under **Related completed tickets**. The agent can distinguish a connection that never opened from **HIST-202**, which connected successfully and timed out while processing.
2. **SUP-105: Show what’s missing and what to do instead.** The log verifies **2.5.0**, but the help search returned general restart guidance and a **2.4.x** article, not an approved article for **2.5.0**. The panel recommends manual support review, not the **2.4.x** step, even though **HIST-203** is a completed case on the same version with similar symptoms. Nothing is routed automatically, and the model is not called.
3. **Optional SUP-106:** If the version itself is missing, the assistant asks for it instead of guessing. A compatible patch, conflicting versions, empty help search, and an already-tried step are also available.

For the architecture beat, open [the Markdown instructions](support-agent-instructions.md) and point to **Decision boundary**: “I can edit how the agent explains the recommendation without changing what the app is allowed to recommend. Code checks compatibility and narrows the ticket search; the agent judges which past failures are actually comparable and explains the approved step.”

Close with: “The technician stays in the ticket and makes the decision. The assistant doesn’t change the ticket or send a reply.”

## Implementation

`public/` holds the simulated ticket view. `server.cjs` handles the **Suggest next step** request. `cases.cjs` maps synthetic tickets to the version and recommendation rules in `workflow.cjs`. If the policy finds one approved action, `agent.mjs` runs the [Markdown instructions](support-agent-instructions.md) through the OpenAI Agents SDK. The tool can only retrieve the article that code approved; it cannot write to a ticket or choose an incompatible article. The visible tool marker is derived from the run's actual tool call. The browser renders the approved action and the separately validated explanation.

To revise the demo prompt, edit `demo/support-agent-instructions.md` and restart the server. It is the full SDK prompt and is loaded server-side. Keep version matching and manual-review decisions in the policy code, not in the prompt.

```bash
npm --prefix demo test
```

The demo tests use localhost HTTP and a fake OpenAI Responses endpoint to exercise the real SDK tool loop without an API key. A live test still requires your own key.
