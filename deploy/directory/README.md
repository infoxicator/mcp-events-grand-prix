# ChatGPT Directory release

Alpic serves the public MCP connection. The directory Worker serves the widget assets, runs race rooms in Durable Objects, streams telemetry over WebSockets, and signs and sends event webhooks. The gateway forwards MCP requests to that Worker and preserves the backend origin in widget results. Alpic documents that subscriptions and their delivery process live outside its serverless runtime. [Alpic endpoints](https://docs.alpic.ai/build-deploy/endpoints)

## Release decisions

- The submission uses **MCP GP**, a fictional grid and original number-and-stripe liveries. Its replay catalog contains Copper Sprint and Cloudbank Challenge. Both use generated timing, motion and race control. The Directory configuration supports autopilot and manual driving.
- Directory builds replace baked signs, tyre prints and crew artwork with neutral materials. The safety car’s bonnet emblem shares a mesh with its bright trim, so this variant omits that mesh. Branded builds retain the original assets.
- Review the third-party audio and venue/source attributions, publisher permissions and final screenshots before submission. [Project asset attribution](../../src/race/assets/ATTRIBUTION.md)
- Obtain the verified publisher name, destination countries, public website, privacy policy, terms, support contact, and a public review walkthrough URL. Review the privacy policy against the configured Cloudflare and Alpic logging and retention settings, including MCP event and radio data. Check the **Metadata & Skills** and **Review information** screens in the portal for the required assets and fields. [OpenAI submission guide](https://developers.openai.com/plugins/deploy/submission) · [Alpic analytics privacy](https://docs.alpic.ai/analytics/privacy)

## Developer branding switch

Use `VITE_BRANDING_MODE=unbranded npm run dev` to preview the fictional series locally. Use `VITE_BRANDING_MODE=unbranded npm run build` for a standard fictional build and set `BRANDING_MODE=unbranded` on its server or Worker. A standard branded build uses `npm run build` and the default server settings.

The Directory build writes to `dist-directory/`. The Wrangler directory environment builds that variant and sets `CHATGPT_DIRECTORY=1`, which takes precedence over a branded setting. The build locks the widget and browser bundles to the fictional series. Alpic forwards the backend mode through the widget resource. There is no URL or widget control for changing branding.

## Deploy and verify

1. Build from the repository root with `npm run build:directory`. Deploy the directory Worker using `npx wrangler deploy --env directory`. Capture its HTTPS origin. Record the release revision and keep the Cloudflare deployment and Alpic environment pinned during review.
2. Create an Alpic project from `deploy/alpic` with Node 24 and Streamable HTTP. Set `RACE_MCP_UPSTREAM` to the directory Worker’s HTTPS URL ending in `/mcp`. Sign in with `npx alpic login`. The Alpic CLI can also upload the gateway directory directly using `alpic deploy` from `deploy/alpic`. For a new project, its `--env-file` option accepts a file containing the upstream setting. [Alpic CLI deployment](https://docs.alpic.ai/cli/deploy)
3. Test the final Alpic `/mcp` endpoint in the Alpic Playground and as a custom MCP server in ChatGPT. Try the prompts in `plugin.json` on desktop and mobile. Check the 3D widget, WebSocket feed, race start, manual cockpit, radio, and practice benchmark viewer. Confirm that the ChatGPT host supports event subscriptions for the users you intend to reach and record the walkthrough in that host. Run a full Beacon audit in the Alpic dashboard to include the live-widget check. [Alpic Beacon](https://docs.alpic.ai/testing/beacon)

## Package and submit

The Alpic Submission Helper can prefill a package from the live server. Compare its listing and test cases with `plugin.json`. To generate a ZIP from this repository instead, save a local JSON input with `developerName`, `mcpURL`, `websiteURL`, `supportURL`, `privacyPolicyURL`, `termsOfServiceURL`, `demoRecordingURL`, and optionally `countries` as a list of two-letter country codes. Run from the repository root:

```sh
node scripts/package-chatgpt-plugin.mjs /path/to/submission.json /path/to/mcp-gp.zip
```

The ZIP contains one unauthenticated Streamable HTTP server, the listing, five positive and three negative review cases, and the app icon. Use release screenshots and a walkthrough that match the actual build. [Alpic Submission Helper](https://docs.alpic.ai/distribution/submissions) · [OpenAI package reference](https://developers.openai.com/plugins/build/plugins)

Upload the ZIP in the OpenAI Plugins dashboard, select the verified publisher, and open the MCP connection setup. Copy the domain verification token into Alpic’s **OpenAI Apps Verification Token** setting, then verify that the well-known URL shown in the portal returns exactly that token. Connect and scan the server, review the findings, fill in the reviewer details, and complete the policy attestations. After approval, select **Publish plugin** in the same dashboard. [OpenAI Plugins dashboard](https://platform.openai.com/plugins) · [Alpic verification instructions](https://github.com/alpic-ai/skybridge/blob/main/skills/chatgpt-app-builder/references/publish.md)
