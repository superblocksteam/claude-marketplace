# Superblocks

Build, import, and manage Superblocks applications from Claude. Connect to your
Superblocks account to create apps, edit them with Superblocks, work with integrations,
and publish apps using the permissions of your signed-in account.

## Requirements and supported apps

- A Superblocks account with access to the applications you want to manage.
- Claude Code or Claude Cowork. The plugin connects to the hosted Superblocks
  MCP server, so nothing needs to be installed on your computer.

## Install and sign in

In Claude Code, add the marketplace and install the plugin:

```text
/plugin marketplace add superblocksteam/claude-marketplace#master
/plugin install superblocks@superblocks-dev
```

Enable one Superblocks plugin at a time. Run `/mcp`, select the plugin's
`superblocks` server, and choose **Authenticate** to sign in to Superblocks in
your browser.

In Cowork, open the plugin's **Connectors** tab, add the `superblocks`
connector, and select **Connect** to sign in. On Team and Enterprise plans, an
organization Owner adds the connector once; each member then connects with their
own account. Start a new task after connecting.

Try requests such as:

- "Create a customer support dashboard in Superblocks."
- "Import this app into Superblocks."
- "List the Superblocks applications I can access."

## What runs and what data is used

The plugin's MCP server is the Superblocks server at
`https://master.superblocks.dev/mcp`. Claude talks to it over HTTPS and signs in
with your Superblocks account through OAuth. Claude stores the sign-in, not the
plugin; disconnect the connector to remove it.

The plugin also runs `hooks/guidance.sh` with `sh` when a session starts and
after each Superblocks tool call in Cowork. It only adds Superblocks usage
instructions to Claude's context, such as opening the editor in Cowork's
browser pane. It reads no files and makes no network requests.

Tool calls send the inputs needed for the requested operation to Superblocks.
These can include prompts, application source files, integration configuration,
and application or query data. Tool results, including account and organization
information, return to Claude. Importing an app uploads its selected source
files. Editing and publishing tools can change applications in your account.
Review the requested operation before approving it.

Service-side retention and handling of customer data follow your organization's
Superblocks agreement. See the [privacy policy](https://www.superblocks.com/legal/privacy),
[subprocessor list](https://www.superblocks.com/legal/subprocessors), and
[terms of service](https://www.superblocks.com/legal/terms).

## Troubleshooting and help

If Claude reports that you are not signed in, reconnect the connector in Cowork,
or choose **Authenticate** again in Claude Code's `/mcp`. If the Superblocks
tools don't appear in Cowork, check that the connector is added and connected.

For sign-in instructions, see the
[configure skill](https://github.com/superblocksteam/claude-marketplace/blob/master/plugins/superblocks-plugin/skills/configure/SKILL.md).
Learn more in the
[Superblocks documentation](https://docs.superblocks.com/).

## License

This plugin uses the [Superblocks Community License Agreement](LICENSE).
