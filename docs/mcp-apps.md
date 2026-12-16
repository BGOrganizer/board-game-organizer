# Board Game Organizer MCP Apps

The [`apps/mcp`](../apps/mcp) workspace implements a remote MCP server and a HeroUI widget for hosts
that support MCP Apps, including ChatGPT. The existing API deployment serves the server at `/mcp`.
The API build compiles and includes the widget. A small public gateway can connect MCP clients to
a protected Development API without exposing the rest of the Preview.
Semantic-release writes the BGO release version to the MCP workspace along with the API, Web and
Mobile versions. The MCP server and the widget both report that version. The public endpoint and
widget resource URI stay stable across releases.

## Capabilities

The [operation registry](../apps/api/src/app/lib/mcp/operations.ts) exposes the current user-facing
API methods for groups, events, tables, registrations, votes and proposals, results and ratings,
profiles, BoardGameGeek, locations, notifications, social relationships and invites. Provider
webhooks, health checks, background workers, infrastructure administration and retired routes stay
outside the MCP interface. Native contact sync, push subscriptions and logo upload chunks are
app-only tools because their inputs contain device data or file bytes. Contact sync and push
registration require the inputs from a compatible client device.

The widget reuses BGO's Web card and popover views for events, tables, groups and history. It also
reuses the responsive leaderboard, finished-table OpenSkill results, BGG game rows and metadata,
location rows, the invite link card, notification cards, profile summaries and the people and
activity rows. The group creation form uses the existing BGO fields and
pickers with verified venues and staged logo uploads. The game information badge in finished-table
results loads missing BGG details through the host’s `get_bgg_games` tool.

Event chat and wall tools share authorization, pagination and mutations with the Web and Mobile
API. In the interactive event detail, open the chat icon or the Wall tab. Managers can publish
text without uploading a photo. The widget shows pending messages, posts, photo previews, comments,
and reactions immediately. Pending items are dimmed and their actions are disabled. Deletions
remove the item immediately and restore it on rejection. Chat and wall receipts update the
widget's Query cache. Contact and inbox writes project known relationship and notification changes
before the tool responds. Interactive writes show one confirmation when the widget projects the
change, or when the tool confirms a write that needed a server result first. A rejection provides
error feedback and explains when the previous view was restored. Reading notifications stays silent.
Direct tool calls return the authorized server result. Failed posts and comments keep their drafts for retry. Photo uploads and reads use
app-only tools, and private image bytes are delivered to the widget without embedding them in the
model-facing response.

Use data tools to answer factual questions and combine BGO records. The `list_events`,
`list_event_tables`, `list_groups` and `discover_groups` tools return structured data. Use
`show_bgo_records` when a user wants interactive cards:

- `mode: "browse"` takes a `list` with `source` set to one of those four operations, plus its
  usual `query` and, for event tables, `params.eventId`. The widget pages through the same list.
- `mode: "selection"` takes up to eight `records` with `kind` and `id`. A table reference also
  needs `eventId`. The server reloads every record through the corresponding authorized BGO
  reader and the widget displays the cards together in the requested order.

The render tool returns a count and pagination indicator to the model. The authorized view data
travels in MCP UI metadata. Table history, individual record details, rankings, notifications and
interactive actions such as the group form have direct widget views. Other operations return their
structured data or action receipts. MCP clients with text-only support can call the underlying
operations for every feature. [MCP Apps UI resources](https://modelcontextprotocol.io/extensions/apps) ·
[OpenAI UI tool patterns](https://developers.openai.com/plugins/build/chatgpt-ui#separate-data-processing-from-ui-rendering).

BGO resource links in the widget open the corresponding detail or list within the chat. The Back
action returns to the previous widget view and preserves its loaded results and selected tab.
Group, Event and Table details share the Web identity cards and tab interfaces. The widget
requests fullscreen when the host offers it and loads each authorized tab on demand through MCP.
Supported hosts also expose a control to expand the current widget or return it to the chat.
External links, such
as BoardGameGeek, still use the host's link-opening flow.

## Hosting and authentication

1. Set `MCP_RESOURCE_URL` to the exact public endpoint for the environment, for example
   `https://api.board-game-organizer.com/mcp`. Set `MCP_CLERK_ISSUER` to the matching Clerk instance's
   HTTPS Frontend API origin, without a trailing slash. Sync the settings through Infisical as
   described in the [operational gates](deployment-operations.md). Both settings are
   required to enable MCP. Development and Production use their own Clerk instances and API data.
   Production keeps `https://api.board-game-organizer.com/mcp` as its public endpoint and OAuth
   audience when the active API provider changes. See the
   [Production DNS switch](deployment-operations.md#production-dns-switch).
2. In the matching Clerk instance, register the full URL under MCP servers and verify Include
   Audience is on. Configure the OAuth application for the MCP client to issue JWT access tokens
   with that resource audience. Configure the client with its host's redirect URIs, OAuth 2.1 authorization
   code flow and PKCE. For ChatGPT onboarding, configure Clerk's support for the client's OAuth
   metadata document when supported by the target instance. Use the exact `/mcp` resource URL and
   configure the custom scopes `bgo:read` and `bgo:write` in the OAuth settings. Advertise both
   scopes and allow them for the intended client. For ChatGPT's registered client, also enable the
   standard `openid` scope so its sign-in request can complete. A client that omits the scope parameter takes
   the configured default scopes. See the
   [Clerk MCP guide](https://clerk.com/docs/nextjs/guides/ai/mcp/build-mcp-server) and
   [OpenAI OAuth guide](https://developers.openai.com/plugins/build/auth).
3. Set `VITE_BGO_WEB_URL` for builds whose widget links should open a Web deployment other than
   `https://app.board-game-organizer.com`. Use the Web origin for the same environment as the API.
4. Connect the MCP host to `MCP_RESOURCE_URL`. In Development, run the sign-in, table history and
   group creation flows with a test account. Check that another account cannot read a private group
   or write to a table it does not manage. Check that calls without the write scope cannot mutate data.

The public protected-resource metadata is at `/.well-known/oauth-protected-resource/mcp`.
The server verifies Clerk OAuth access tokens, including the issuer, audience, expiration and
scopes. Ordinary BGO session tokens remain confined to the existing REST clients. The widget uses
host-mediated tool calls. It never receives or forwards OAuth credentials. The existing API handlers
continue to enforce group roles, private data visibility, consent and validation for every tool call.

## GitHub release packages

The Production GitHub release includes a portable MCP plugin ZIP with the semantic-release
version and Production endpoint. The Development prerelease for the PR selected by
`BGO_MCP_GATEWAY_PR_NUMBER` includes a ZIP named for that PR and its verified preview commit.
The Development ZIP connects to `https://bgo-mcp-development-three.vercel.app/mcp`.
Both archives include the BGO logo and the public OAuth connection configuration. The API deployment
delivers the server and interactive widget.

Use the Production ZIP to start a [ChatGPT and Codex directory submission](https://developers.openai.com/plugins/deploy/submission).
Provide the published privacy policy and terms in the OpenAI submission portal. For the
[Claude directory](https://claude.ai/directory/manage), submit the Production endpoint as an MCP connector.

## Try the tools in Codex

Use the public gateway URL with `/mcp` appended. Register that exact URL in Clerk and set the
protected API deployment's `MCP_RESOURCE_URL` to it. `BGO_DEV_MCP_URL` is a local shell variable
holding the same value for the commands below. If Codex runs on the same machine as a locally
configured API, it can also connect directly over loopback with matching OAuth configuration.

```bash
codex mcp add bgo-dev --url "$BGO_DEV_MCP_URL" --oauth-resource "$BGO_DEV_MCP_URL"
codex mcp login bgo-dev --scopes bgo:read,bgo:write
codex mcp list
codex
```

Use `/mcp` to check the server in the new session. Start with “Show my scheduled BGO events” or
“Show my table history”. Before testing writes, use a Development account and a test group or
event. Configure `default_tools_approval_mode = "writes"` for `mcp_servers.bgo-dev` in your private
Codex configuration if you want explicit Codex approval for every write. On a headless Raspberry,
use `--no-browser` on `codex mcp login`, open the displayed authorization URL on your computer,
and paste the full callback only into the terminal running the login.
[Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

To inspect the interactive cards within a chat, open **ChatGPT Plugins → + → Add custom MCP server**,
enter the same Development endpoint, and configure OAuth. Install the plugin, select it via `@`
in a new conversation, and sign in with a Development account when prompted. Account and workspace
permissions govern access to custom servers. Codex can also run the Playwright widget tests using
the local browser and the emulated MCP host. Those tests exercise UI interaction separately from
the Clerk login and production data.
[Connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt#add-the-mcp-server)

## Gateway deployment

The PR and main workflows deploy the gateway in jobs separate from the API and APK. The gateway
jobs are opt-in and deploy when the gateway source or its deployment action changes. Set
`VERCEL_MCP_GATEWAY_PROJECT_ID` in the corresponding GitHub environment. Use the dedicated Vercel
project `bgo-mcp-development` for Development and `bgo-mcp-production` for Production. Set
`BGO_MCP_GATEWAY_PR_NUMBER` in Development to the PR selected for that gateway.
The selected PR's API alias follows its verified Preview deployments. If the selection changes
without changes to the gateway files, deploy the gateway for the newly selected PR.
Switching Vercel accounts also requires the new organization, token and gateway project in the
GitHub environment. Keep the public MCP URL stable to retain the existing Clerk resource and
client configuration.

If the public MCP URL changes, update the resource in Clerk's matching instance and use the exact
new URL in `MCP_RESOURCE_URL`. Clerk's MCP administration uses `applications:read` to find the
application and `applications:manage` to update the resource, subject to the workspace role.
[Clerk MCP configuration](https://clerk.com/docs/guides/ai/mcp/clerk-mcp-server#configure-authentication-for-your-own-mcp-server)

Keep `VERCEL_PROTECTION_BYPASS` as a sensitive server-side variable in the Development gateway's
Vercel project. The Development build targets the verified PR API alias. The Production build
targets `https://api.board-game-organizer.com` and rejects a configured Preview bypass. Use separate
Clerk instances and exact `MCP_RESOURCE_URL` values for the two environments.

For a manual build, run
`bun apps/mcp/gateway-build.mts <project-directory>/.vercel/output <development|production>`.
Deploy the prebuilt output to the matching dedicated Vercel project and set `BGO_MCP_UPSTREAM_URL`
to the API origin for that target. The gateway forwards `POST /mcp` for tool calls and `GET /mcp`
for OAuth discovery probes. It also forwards `GET` and `OPTIONS` on
`/.well-known/oauth-protected-resource/mcp`. API deployment protection and Clerk authorization still
apply. Run-scoped CI databases do not expose the MCP resource.

## Example flows

### Read my table history

```mermaid
sequenceDiagram
    actor Player
    participant Host as Chatbot
    participant Clerk
    participant API as BGO API
    Player->>Host: Show my table history
    Host->>API: Discover list_table_history and its widget reference
    opt The player has not connected BGO
        Host->>Clerk: Authorize with PKCE and the BGO resource audience
        Player->>Clerk: Sign in and grant read access
        Clerk-->>Host: OAuth access token
    end
    Host->>API: list_table_history with read scope
    API->>API: Check the token and load the player's permitted tables
    API-->>Host: History data
    Host->>API: Read the HeroUI widget resource
    Host-->>Player: History cards with paging and table links
```

### Create a group

```mermaid
sequenceDiagram
    actor Player
    participant Host as Chatbot and widget
    participant Clerk
    participant API as BGO API
    Player->>Host: Create a group
    Host->>API: prepare_group_creation
    API-->>Host: Validated draft and HeroUI form
    Player->>Host: Complete and submit the form
    opt Write scope is required
        Host->>Clerk: Obtain consent for write access
        Clerk-->>Host: Scoped OAuth access token
    end
    Host->>API: create_group with write scope
    API->>API: Apply BGO group and membership rules
    API-->>Host: Saved group or validation error
    Host-->>Player: Confirmation and group link
```

If the host loses a creation receipt, the widget links to the player's groups to check the result
before a new submission.

## Local checks

```bash
bun run --filter @board-game-organizer/mcp test:coverage
bun run --filter api test src/app/lib/mcp
bun run --filter api build
bun run --filter @board-game-organizer/mcp test:e2e
```

The suites cover JSON-RPC requests over Streamable HTTP, OAuth JWT verification using a local RSA
key, independent request identities, route coverage and the widget with React Testing Library and
HeroUI. The Playwright suite renders the packaged widget in Chromium with an emulated MCP host and a
restricted iframe. Run it after the build with Playwright Chromium installed. OAuth linking in
ChatGPT and authenticated
end-to-end acceptance depend on the live host and configured Development OAuth client.
