# Local support desk demo

Run from the repo root with Node 22+:

```bash
npm ci --prefix demo
npm --prefix demo start
```

Open http://127.0.0.1:3000. The demo reads `OPENAI_API_KEY` from the shared `.env` in the repository's parent directory. To override it, set the key in your shell or in a local `demo/.env` file:

```dotenv
OPENAI_API_KEY=YOUR_KEY_HERE
```

The .env file is ignored by Git and not served by the app. Restart after editing it. The HTTP server binds to 127.0.0.1, accepts only prewritten fixture IDs from the browser, does not store tickets, and does not connect to external ticketing or documentation tools. SDK tracing is disabled for this demo.

## Quick checks

| What you see | What it means |
| --- | --- |
| Rules only · API key not configured | No OpenAI key is configured. You can still check all rules and UI behavior. |
| Recommended steps | The agent selected an applicable article and wrote steps from its instructions. **Why this applies** explains how the instructions fit the failure. |
| Rules only · AI note unavailable | The key may be invalid, the model unavailable, or the API output did not validate. Check your API project/key and optional model override. No article is picked by version alone. A safe manual-review or historical-lead result stays visible. |
| Rules check | Expected for missing/conflicted version, no article or usable prior resolution, or an already-attempted step. No model call. |

## Synthetic data sources

- [Failed-run logs](fixtures/logs/) are separate text files. The demo reads the version from the actual log field, and the ticket shows the full log.
- [Troubleshooting articles](fixtures/kb/) are local demo equivalents of the sandbox knowledge base. Expand the selected article under **Evidence** in the recommendation to inspect it. The SDK tool reads the full local articles that code passed through the version and attempted-step filters.
- The search results deliberately have no article tagged for 2.5.x. General restart guidance is not a match. All source reads are local.
- [Completed support tickets](fixtures/completed-tickets.json) include 15 completed issues and one open comparison record, with a fixed demo date of December 4, 2026. Code limits candidates to the last 30 days, an exact connector version, and at least two shared failure keywords. Code sends at most eight candidates to the SDK. On an eligible SDK run, the agent compares symptoms and selects up to two meaningful matches; rules-only results show keyword matches. With no applicable article, a single same-stage, untried, read-only check from a matching prior resolution can be shown as a historical lead. The check is prewritten in the synthetic fixture, never generated as advice. If the SDK is available it assesses comparability and can abstain.

## Recording guide

Start with: “This is a simulated ticketing workspace. The technician gets one next step, the evidence for it, and a clear explanation when the evidence isn’t enough.”

1. **SUP-104: Show contextual article choice.** Click **Suggest next step**. Point to the ticket’s failed restart and the log’s failed source connection. Expand **Check the connection (2.4.x)** under **Evidence**. Compare its instructions with **Recommended steps**, which should cover the connection check and dashboard verification after recovery. Compare this with **SUP-112**, which runs on the same connector version and fails during row processing. Open **Candidates compared: 8** to show the ticket shortlist, then open a selected result under **Related completed tickets**. **HIST-201** and **HIST-207** failed before connecting; **HIST-202** connected successfully and timed out later, and **HIST-211** finished syncing but had a reporting-side delay. They share words, but not the failure.
2. **SUP-105: No article, but a useful prior resolution.** The log verifies **2.5.0** and the help search has no approved article for it. Open **HIST-203** in a new tab or window to see how the previous technician correlated the failed run with a source outage. The panel surfaces a read-only check to consider, not a verified diagnosis or approved fix. **SUP-109** also has a historical lead, and its help search returned no articles.
3. **SUP-112 (same version, different failure):** The connection succeeds on **2.4.1**, then row processing times out. Expect the processing-timeout article, not the connection article.
4. **SUP-111 (no article or usable prior case):** The version is **2.6.0**. With neither source supporting a step, the demo recommends manual review and skips the model. **SUP-106** optionally shows a missing version instead.

For the architecture beat, open [the Markdown instructions](support-agent-instructions.md) and point to **Evidence and article selection** and **Output**. The server checks which articles are eligible. The agent chooses one that fits the failure and turns its instructions into steps for the technician.

Close with: “The technician stays in the ticket and makes the decision. The assistant doesn’t change the ticket or send a reply.”

## Implementation

`workflow.cjs` checks the verified connector version, filters incompatible articles and already-tried actions, and narrows the prior-ticket search. `agent.mjs` reads the [Markdown instructions](support-agent-instructions.md) and gives the model a read-only tool to retrieve the full eligible articles. The agent returns an article ID and an ordered set of steps grounded in that article, or abstains. The server validates the selected ID, citations and step format. No API key means no article is selected, even when versions match. Historical leads remain separate from approved guidance.

To revise the demo prompt, edit `demo/support-agent-instructions.md` and restart the server. It is the full SDK prompt and is loaded server-side. Keep version matching and manual-review decisions in the policy code, not in the prompt.

```bash
npm --prefix demo test
```

The demo tests use localhost HTTP and a fake OpenAI Responses endpoint to exercise the real SDK tool loop without an API key. A live test still requires your own key.
