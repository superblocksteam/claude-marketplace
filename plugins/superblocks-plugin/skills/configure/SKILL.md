---
name: configure
description: Connect the Superblocks plugin to a Superblocks account in Claude Cowork or Claude Code.
---

# Configure Superblocks

The plugin connects to a hosted Superblocks MCP server, the one its `.mcp.json`
names for this plugin channel. Nothing runs on the user's computer, so Node.js,
a terminal, and an API key are not needed.

## Connect in Cowork

1. Open the plugin's settings and select its **Connectors** tab. The
   `superblocks` connector shows there.
2. Add the connector. On Team and Enterprise plans only an organization Owner
   can add it, or an Enterprise member whose role can manage the organization's
   libraries. If the user can't add it, ask them to have an Owner add it once
   for the organization.
3. Select **Connect** and sign in to Superblocks in the browser window that
   opens. Each member connects with their own Superblocks account.
4. Start a new task. The Superblocks tools load once the connector is connected.

## Connect in Claude Code

Run `/mcp`, select the `superblocks` server from this plugin, and choose
**Authenticate**. Finish signing in to Superblocks in the browser, then return
to Claude Code.

## Sign-in problems and switching accounts

If a Superblocks tool reports that the user is not signed in, or the user wants
another account, reconnect: **Disconnect** and **Connect** on the connector in
Cowork, or **Clear authentication** and **Authenticate** in Claude Code's `/mcp`.
Do not ask the user to restart Claude.

## Server

Each plugin channel connects to one fixed Superblocks server. The plugin has no
setting to change it. A user on another Superblocks server adds that server's
`/mcp` URL as their own custom connector instead.
