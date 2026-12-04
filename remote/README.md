# Enable @mentions and assignment in Jira Cloud

This adds a Forge `rovo:agentConnector` for **Troubleshooting Assistant**. The same workflow module powers the Jira sidebar and the Remote Agent. A different surface, including a future ChatGPT Workspace Agent, could use that workflow behind a separately authorized adapter. This repo does not publish a Workspace Agent or expose such an adapter.

## 1. Prepare Forge and Jira

Use the [main README](../README.md) to clone, install dependencies, prepare two synthetic Jira issues and sign in. If you already ran `forge register` in this checkout, **reuse its app ID**. Don’t register again. Keep Rovo and the work-item agent experience available on your test site; the install may need site-admin consent. The [Atlassian work-item guide](https://support.atlassian.com/jira-software-cloud/docs/collaborate-on-work-items-with-ai-agents/) describes access and work-item collaboration.

## 2. Host the A2A service

Use a Node 22+ host you control with a publicly reachable HTTPS origin and one always-running instance. Deploy from the repo root with:

- Build: `npm ci --prefix remote --omit=dev`
- Start: `npm --prefix remote start`
- Health check: `GET /healthz`
- Alternative container build: `docker build -f remote/Dockerfile -t jira-support-remote .`

Set these variables in the **service's** environment (not in the repo or Jira):

| Variable | Value |
| --- | --- |
| `FORGE_APP_ID` | The full `ari:cloud:ecosystem::app/…` from your local manifest after registration. |
| `JIRA_CLOUD_ID` | The allowed Jira site's cloud ID, not its site name. |
| `DEMO_VERIFIED_ISSUE`, `DEMO_MISSING_ISSUE` | Two distinct synthetic issue keys, as in the main README. |
| `DEMO_EDGE_ISSUES` | Optional JSON map from the [edge-case suite](../README.md#optional-jira-edge-case-suite); use the same map as the sidebar. |
| `OPENAI_API_KEY` | Your OpenAI project key, entered via the host's secret settings. The hosted service cannot read Forge variables. |
| `OPENAI_MODEL`, `PORT` | Optional model override and host port. Default port is 3000; most hosts set it. |

Without the OpenAI key, the demo uses the deterministic rules and explicitly labels the result. A missing version, no applicable article, or a prior attempted step never needs an API call.

## 3. Enable the connector and deploy

From the repo root, use the HTTPS origin of the service you just started:

```bash
node scripts/enable-remote.cjs https://YOUR_PUBLIC_HOST
forge lint
forge deploy -e development
```

The script edits your local `manifest.yml`, preserving the application ID and sidebar. Review the diff. The Forge CLI may ask you to confirm the change from mentioning the app system user to mentioning the Remote Agent identity. On a fresh installation, run:

```bash
forge install -e development --site YOUR_SITE.atlassian.net --product jira
```

If the same app is already installed, run the same command with `--upgrade` to apply the new manifest. Use a Forge app contributor for development testing. The [Forge install reference](https://developer.atlassian.com/platform/forge/cli-reference/install/) and [connector limitations](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent-connector/) explain installation and contributor access.

## 4. Verify in Jira

1. Open the verified-version Jira issue and type **@Troubleshooting Assistant** in a comment. Select the actual agent from the menu before posting the mention. The agent result should appear in Jira's agent experience. For the live model path, look for **OpenAI rationale + verified rule**.
2. Open a second test issue and select **Troubleshooting Assistant** in the Assignee field to verify assignment. Use only synthetic issues; you can reassign them to the previous assignee afterward.
3. On a known-version ticket with no matching article, confirm **No applicable help article found** with no recommendation. When a version is missing, the answer should ask for it.
4. If the agent won't appear in the picker, verify the Forge installation is upgraded, the invoking user is an app contributor, and work-item agent capabilities are enabled. If it appears but never responds, verify `/healthz`, the app ID and site ID, and the service's deployment logs. Do not log invocation tokens or ticket text.

## Implementation and boundaries

Jira calls `POST /a2a/json-rpc` with a Forge Invocation Token. The service validates the signed token against Atlassian's JWKS, then checks its app, endpoint and allowed site. It accepts only assignment and comment-mention issue events on configured synthetic tickets. It ignores freeform comment and prompt text; only static synthetic evidence is sent to OpenAI. It doesn't call Jira REST, request Jira OAuth tokens, or write a comment. Jira may show or share the agent's response in its own UI.

The connector returns a working task immediately and supports `GetTask` and `CancelTask`. Tasks are installation-scoped, expire after an hour and are stored only in memory, so use **one process** for this demo; a restart clears tasks. Polling isn't a new model run. Freeform follow-up chat and agent streaming are out of scope. Production would need resilient task storage, user authorization checks throughout and real, approved evidence sources.

Local verification:

```bash
npm test
npm ci --prefix remote
npm --prefix remote test
```

References: [Jira Remote Agent protocol](https://developer.atlassian.com/platform/forge/remote-agents-in-jira/) · [Forge Remote token validation](https://developer.atlassian.com/platform/forge/remote/essentials/).
