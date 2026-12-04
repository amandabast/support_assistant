# Version-aware support assistant

A local demo for an integration support technician investigating a failed overnight sync. The technician gets one suggested next step, its supporting evidence, and a clear handoff when there is no applicable guidance. Related completed tickets are shown separately as context.

## Run the demo

With Node.js 22 or later, run these commands from the repository root:

```bash
npm ci --prefix demo
npm --prefix demo start
```

Open [localhost:3000](http://127.0.0.1:3000). Start with **SUP-104** and **SUP-112** for two failures on the same version that need different articles, then **SUP-105** for a prior-ticket diagnostic lead with no applicable article. Use **SUP-111** to show a case with neither. The demo never changes tickets or sends replies.

For the live OpenAI Agents SDK explanation, the demo can read `OPENAI_API_KEY` from the shared `.env` beside this repository. A key set in the shell or in `demo/.env` takes precedence. Restart the server after editing either file. Without a key, the demo runs in rules-only rehearsal mode. The ticket interface, logs, and help articles are synthetic.

- [Setup, recording guide, and tests](demo/README.md)
- [Editable agent instructions](demo/support-agent-instructions.md)
