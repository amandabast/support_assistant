# Version-aware support assistant

A local demo for an integration support technician investigating a failed overnight sync. The agent recommends steps using an applicable help article, a comparable completed ticket, or the current ticket and log.

## Run the demo

With Node.js 22 or later, run these commands from the repository root:

```bash
npm ci --prefix demo
npm --prefix demo start
```

Open [localhost:3000](http://127.0.0.1:3000). Start with **SUP-104** and **SUP-112** for two failures on the same version that need different articles, then **SUP-105** for a prior-ticket diagnostic lead with no applicable article. Use **SUP-111** to show a case with neither. The demo never changes tickets or sends replies.

Recommendations require `OPENAI_API_KEY`. The demo reads it from the shared `.env` beside this repository, and a key set in the shell or in `demo/.env` takes precedence. Restart the server after editing either file. The ticket interface, logs, and help articles are synthetic.

- [Setup, recording guide, and tests](demo/README.md)
- [Editable agent instructions](demo/support-agent-instructions.md)
