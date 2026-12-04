# Version-aware support assistant for Jira Cloud

A read-only Forge sidebar for **standard Jira Cloud**. Jira Service Management is not required. On a regular Jira issue, open **Troubleshooting assistant** in the right-hand issue context and click **Suggest next step**. The sidebar renders the next action, why it applies and its evidence. It does not create or update issues, add comments, or send replies.

## Jira @mentions and assignments (Remote Agent)

The sidebar remains the fallback. To invoke the same support workflow by @mention or assignment, enable the optional **Troubleshooting Assistant** Remote Agent. Jira passes the ticket event to a small authenticated A2A service; the service reuses the sidebar's version checks, fixtures and OpenAI output validation and returns the recommendation in Jira's agent UI. It does not post its own comments or change tickets. This is an OpenAI-powered remote service, not a ChatGPT Workspace Agent or an automatic agent installed by cloning.

[Remote Agent setup and verification](remote/README.md) · [Atlassian connector reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent-connector/)

## Run it on your Jira Cloud sandbox

Prerequisites: Node.js 22, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), and permission to install apps on `YOUR_SITE.atlassian.net`. Use your own Atlassian account. Nothing is registered or deployed by cloning.

1. In a regular Jira sandbox project, create **two new test issues**: “Failed overnight sync (verified version)” and “Failed overnight sync (version missing).” Use this description in both:

   ```text
   [SYNTHETIC SUPPORT DEMO]
   The overnight sync failed. The sales dashboard is out of date.
   Restart already attempted.
   ```

2. From the repo root, install dependencies, test, and register the app **once**. Registration adds your Forge app ID to the manifest.

   ```bash
   npm ci
   npm test
   forge login
   forge register jira-version-aware-support
   ```

3. Before deployment, set the two real Jira keys. For the working OpenAI path, set the API key as an encrypted Forge variable. Don’t paste API keys into a ticket, source file, or chat. Forge prompts for the key without passing it as a command-line argument.

   ```bash
   forge variables set -e development DEMO_VERIFIED_ISSUE YOUR_FIRST_ISSUE_KEY
   forge variables set -e development DEMO_MISSING_ISSUE YOUR_SECOND_ISSUE_KEY
   forge variables set --encrypt --environment development OPENAI_API_KEY
   forge lint
   forge deploy -e development
   forge install -e development --site YOUR_SITE.atlassian.net --product jira
   ```

   The default model is `gpt-4.1-mini-2025-04-14`. If your API project doesn’t have access, set `OPENAI_MODEL` to a Responses model you can use that supports Structured Outputs, then redeploy. If you skip the key, the panel explicitly says **Rules only · API key not configured**. That state is useful for smoke testing the UI and permissions, not for claiming a live OpenAI run. Changes to Forge variables take effect after deploy.

4. Open each issue in the standard issue view. Expand **Troubleshooting assistant** and click **Suggest next step**. If Forge asks you to authorize Jira access, complete the prompt and refresh the issue.

## Optional Jira edge-case suite

Keep the two original demo variables set. Create any of the additional synthetic tickets below with the same marker and restart sentence shown above. Map their issue keys to the corresponding fixture in one Forge variable, then redeploy.

```bash
forge variables set -e development DEMO_EDGE_ISSUES '{"DEMO-3":"verified_patch","DEMO-4":"conflict","DEMO-5":"no_article","DEMO-6":"empty_kb","DEMO-7":"already_tried"}'
forge deploy -e development
```

Replace the example issue keys with the actual Jira keys. The original verified and missing tickets retain their mappings.

| Fixture | Test condition | Expected result |
| --- | --- | --- |
| `verified_patch` | Run log confirms connector 2.4.8. | Select the same 2.4.x article as 2.4.1. |
| `conflict` | The run log says 2.4.1; a deployment record says 2.5.0. | Ask for the installed version. No recommendation or API call. |
| `no_article` | Run log confirms 2.5.0; only the 2.4.x guide is versioned. | Show “No applicable help article found” and route to manual review. No API call or cross-version advice. |
| `empty_kb` | Run log confirms 2.4.1; the mock help search returns zero documents. | Show the no-article result and explain the search was empty. No API call. |
| `already_tried` | Run log confirms 2.4.1; the ticket records the connection check was tried. | Route to manual review without repeating the action. In the issue description, add the exact sentence: `Connection status check already attempted.` |

The mock logs and help catalogue stay in the repository. Any corresponding Confluence pages are demonstration reference copies, not a live integration.

## What to show in the recording

| Case | Expected result |
| --- | --- |
| Manual baseline | Show the Jira ticket’s failed restart and the need to inspect the log and article compatibility. |
| Verified version | The mock run identifies version 2.4.1. The app excludes the restart guide, selects the 2.4 troubleshooting article, and shows its approved next step and evidence. With a live key, an OpenAI rationale explains the match. |
| Missing version | The panel asks for the installed version. It does not show version-specific advice and makes no OpenAI call. |

**What’s real:** the Jira issue view and permissioned read, the compatibility checks, and the OpenAI call when configured. **What’s mocked:** ticket content, failed-run logs and help articles. The demo binds each designated Jira key to a local log fixture. It does not connect to production telemetry or a knowledge base.

## Where to troubleshoot

| If you see | Check |
| --- | --- |
| Panel missing | Verify app installation in **Jira** and deployment in the same environment. Open the regular issue view, not a customer portal. Reload after installation. |
| “Not a configured demo ticket” | Verify both Jira keys are set, distinct, and spelled correctly. Redeploy after changing variables. |
| “Use a synthetic demo ticket” | Paste the exact marker and restart line into the issue description. |
| Jira HTTP 401, 403 or 404 | Check app authorization, issue access, and site/deployment environment. The resolver reads as the current Jira user. |
| “Rules only · AI note unavailable” | Check API project access, model availability, credits, and the encrypted key. The approved rule stays visible when model output is unavailable. |
| Resolver error | In the repo, use `forge logs -e development`. Do not add raw customer text or tokens to logs. |

## How it works

`manifest.yml` adds the issue panel and grants only Jira read and OpenAI backend access. `src/index.js` takes the issue ID from Forge context, checks it against the demo configuration, and reads the description as the current user. `src/workflow.cjs` runs the compatibility gate and excludes attempted steps. `src/openai.cjs` calls the Responses API once only for the eligible case. It sends three synthetic evidence records, never raw Jira text, issue keys, credentials, or customer telemetry. Structured Outputs shapes the rationale and citations; the app checks the returned IDs. The recommendation itself always comes from the eligible article, not model prose. `src/frontend/index.jsx` renders the result in the issue panel.

For production, separately validate telemetry identity, article approvals and version metadata, data handling and egress, issue permissions, and the support team’s review workflow. This prototype is not ready for real customer data.

References: [Forge issue context](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-context/) · [Forge app registration](https://developer.atlassian.com/platform/forge/cli-reference/register/) · [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs).
