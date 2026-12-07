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
| Recommendation with cited evidence | The agent wrote and arranged the response. With a missing or disputed version, the steps include checking the installed version. A prior resolution may support a historical diagnostic lead. |
| Set OPENAI_API_KEY or agent error | The agent needs a valid API key and a working model to return recommendations. |

## Synthetic data sources

- [Failed-run logs](fixtures/logs/) are separate text files. The demo reads the version from the actual log field, and the ticket shows the full log.
- [Troubleshooting articles](fixtures/kb/) are local demo equivalents of the sandbox knowledge base. Open the [help library](http://127.0.0.1:3000/help) for the manual workflow. The SDK tool reads articles matched to the failed-run log's connector version. The agent uses the ticket notes to decide whether an action was already tried.
- The search results deliberately have no article tagged for 2.5.x. General restart guidance is not a match. All source reads are local.
- [Support tickets](fixtures/completed-tickets.json) include 15 completed issues and one open comparison record, with a fixed demo date of December 4, 2026. The retrieval code returns tickets dated within 30 days that share at least two failure keywords. It uses the last update when recorded and otherwise uses the completion date. The agent judges comparability across versions and statuses. If a prior resolution supports a diagnostic, the agent writes the check and cites the ticket.

## Recording guide

Start with: “This is a simulated ticketing workspace. The technician gets one next step, the evidence for it, and a clear explanation when the evidence isn’t enough.”

1. **SUP-104: Show contextual article choice.** Click **Suggest next step**. Point to the ticket’s failed restart and the log’s failed source connection. Open the cited connection guide from its link and compare its instructions with the agent’s response. Then try **SUP-112**, which uses the same connector version and fails during row processing.
2. **SUP-105: No article, but a useful prior resolution.** The log verifies **2.5.0** and the help search has no approved article for it. Open **HIST-203** in a new tab or window to see how the previous technician correlated the failed run with a source outage. The panel surfaces a read-only check to consider, not a verified diagnosis or approved fix. **SUP-109** also has a historical lead, and its help search returned no articles.
3. **SUP-112 (same version, different failure):** The connection succeeds on **2.4.1**, then row processing times out. Expect the processing-timeout article, not the connection article.
4. **SUP-110 (connection check already tried):** The version filter still returns the 2.4 guides. The agent reads the prior attempt in the ticket and recommends an untried diagnostic. **SUP-106** shows how the agent includes confirming the installed version when the log omits it.

For the architecture beat, open the [Markdown instructions](support-agent-instructions.md) and point to **Constraints** and **Output Template**. The server matches articles to the log version. The agent judges whether an article applies and writes steps using the article, prior resolution, or current case evidence.

Close with: “The technician stays in the ticket and makes the decision. The assistant doesn’t change the ticket or send a reply.”

## Implementation

The application filters articles by the failed-run log's connector version and retrieves tickets by date and keyword overlap. `agent.mjs` reads the [Markdown instructions](support-agent-instructions.md) and gives the agent a read-only article tool. The agent decides relevance, interprets prior attempts and disputed versions, and writes the response. The server validates renderable blocks and resolves references to local links or original source text. Recommendations require an API key.

To revise the demo prompt, edit `demo/support-agent-instructions.md` and restart the server. It is the full SDK prompt and is loaded server-side.

```bash
npm --prefix demo test
```

The demo tests use localhost HTTP and a fake OpenAI Responses endpoint to exercise the real SDK tool loop without an API key. A live test still requires your own key.
