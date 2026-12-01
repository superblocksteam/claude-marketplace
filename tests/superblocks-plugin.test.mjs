import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repoFile = (path) => new URL(`../${path}`, import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(repoFile(path), "utf8"));

test("the directory listing includes a README in the installed plugin folder", async () => {
  const readme = await readFile(repoFile("plugins/superblocks-plugin/README.md"), "utf8");
  const prose = readme.replace(/```[^]*?```/g, "").trim();
  assert.ok(prose.split(/\s+/).length >= 40, "The directory requires at least 40 prose words");
});

test("the directory listing uses a square PNG icon from the installed plugin folder", async () => {
  const icon = await readFile(repoFile("plugins/superblocks-plugin/.claude-plugin/icon.png"));
  assert.ok(
    icon.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
    "Icon must be a PNG",
  );
  assert.equal(icon.toString("ascii", 12, 16), "IHDR");
  const [width, height] = [icon.readUInt32BE(16), icon.readUInt32BE(20)];
  assert.equal(width, height, "The directory requires a square icon");
  assert.ok(width >= 512 && width <= 2048, `The directory requires 512 to 2048 px, got ${width}`);
  assert.ok(icon.length < 2 * 1024 * 1024, "The directory requires an icon under 2 MB");
});

test("the installed plugin includes the Superblocks Community License Agreement", async () => {
  const license = await readFile(repoFile("plugins/superblocks-plugin/LICENSE"), "utf8");
  assert.match(license, /^Superblocks Community License Agreement\n/);
});

test("the plugin connects to the dev server's hosted MCP and ships no CLI", async () => {
  const [marketplace, manifest, mcp, setup] = await Promise.all([
    readJson(".claude-plugin/marketplace.json"),
    readJson("plugins/superblocks-plugin/.claude-plugin/plugin.json"),
    readJson("plugins/superblocks-plugin/.mcp.json"),
    readFile(repoFile("plugins/superblocks-plugin/skills/configure/SKILL.md"), "utf8"),
  ]);
  assert.equal(marketplace.plugins[0].version, manifest.version);
  assert.deepEqual(mcp, {
    mcpServers: { superblocks: { type: "http", url: "https://master.superblocks.dev/mcp" } },
  });
  assert.equal("userConfig" in manifest, false);
  for (const file of ["package.json", "package-lock.json", "scripts/launch-mcp.mjs"])
    await assert.rejects(readFile(repoFile(`plugins/superblocks-plugin/${file}`)), {
      code: "ENOENT",
    });
  assert.match(setup, /https:\/\/master\.superblocks\.dev\/mcp/);
  assert.match(setup, /Owner/);
  assert.doesNotMatch(setup, /set_server|plugin\.json|Node\.js 24/);
});

const APP_ID = "00000000-0000-4000-8000-000000000001";
const EDIT_URL = `https://app.superblocks.com/code-mode/applications/edit/${APP_ID}`;
// Tool names measured in Cowork against the hosted MCP server (2026-11-25).
const COWORK_TOOL = "mcp__superblocks__";
const CLAUDE_CODE_TOOL = "mcp__plugin_superblocks_superblocks__";
const NAVIGATION = { action: "open_editor", url: EDIT_URL };

// A start_app result logged from a Cowork session, with its ids replaced.
const START_APP_RESULT = {
  applicationId: APP_ID,
  editUrl: EDIT_URL,
  mode: "BUILD",
  name: "Build a small app for tracking team lunch orders.",
  status: "building",
  browser: {
    captureMode: "gateway_chromium",
    canvas: { editUrl: EDIT_URL, openWhileBuilding: "claude_cowork_side_panel_only" },
    driver: {
      mustNotCloseUntil:
        "the Superblocks task is done (status ready, or the user no longer needs the browser session)",
    },
    hostBrowserTools: "cowork_embedded",
    uiOrigin: { navigate: "https://app.superblocks.com" },
  },
  agentInstructions:
    "Call `check_app_progress` with this `applicationId` to follow the turn. Relay each new activity line to the user as it arrives.",
};

// The gateway's Cowork guidance, stated as facts. Each test asserts a whole text.
const TOOLSEARCH =
  "select:mcp__remote-devices__Claude_Browser__preview_start,mcp__remote-devices__Claude_Browser__navigate,mcp__remote-devices__Claude_Browser__tabs_context";
const BROWSER_TOOLS = `Cowork's browser pane tools load through ToolSearch with query ${TOOLSEARCH}. When a check_app_progress or get_app result includes browserNavigation, its exact URL is shown in Cowork's embedded Page browser before any other action. An app that is already open there is not reloaded; otherwise its URL goes into the Page URL field, followed by Enter. The app counts as loaded after normal authentication or canonical URL redirects; a blank tab does not count. The Page stays open so the user can watch the live canvas update.`;
const APP_LOAD_CHECK =
  "Superblocks' automatic verification is a load check and inspection of visible state, not a feature-by-feature test run. Interactive feature tests run only when the user requests testing. A load check does not click app controls or inspect API traffic; normal navigation and authentication are allowed. Superblocks' own test results are still relayed. A load check alone does not show that features passed.";
const PUBLISH_DETAILS =
  "This result's publishDetailsUrl is the publish details page, which shows the rollout live. In Cowork it is open in the embedded Page browser before any other action, and the publish details are checked to have loaded.";
const EDITOR =
  "This result's browserNavigation URL is the Superblocks editor for this app. In Cowork it is open in the embedded Page browser before any other action";

// The fields follow a hook input recorded in Claude Code. In both hosts the tool
// result is the gateway's pretty-printed JSON inside a text content block.
async function runGuidance(event, tool, value = {}, toolInput = { applicationId: APP_ID }) {
  const input = {
    session_id: "00000000-0000-4000-8000-000000000000",
    hook_event_name: event,
    ...(tool && {
      tool_name: tool,
      tool_input: toolInput,
      tool_response: [
        { type: "text", text: `${JSON.stringify({ kind: "ok", value }, null, 2)}\n` },
      ],
    }),
  };
  const child = spawn("sh", [
    fileURLToPath(repoFile("plugins/superblocks-plugin/hooks/guidance.sh")),
    event,
  ]);
  child.stdin.end(JSON.stringify(input));
  let stdout = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  const [code] = await once(child, "exit");
  assert.equal(code, 0);
  if (!stdout) return undefined;
  const { hookSpecificOutput } = JSON.parse(stdout);
  assert.equal(hookSpecificOutput.hookEventName, event);
  return hookSpecificOutput.additionalContext;
}

test("plugin hooks run the guidance script at session start and after Cowork Superblocks calls", async () => {
  const { hooks } = await readJson("plugins/superblocks-plugin/hooks/hooks.json");
  const command = (event) => `sh "\${CLAUDE_PLUGIN_ROOT}/hooks/guidance.sh" ${event}`;
  assert.deepEqual(hooks.SessionStart, [
    { hooks: [{ type: "command", command: command("SessionStart") }] },
  ]);
  for (const event of ["PostToolUse", "PostToolUseFailure"]) {
    const [{ matcher, hooks: entries }] = hooks[event];
    assert.deepEqual(entries, [{ type: "command", command: command(event) }]);
    assert.match(`${COWORK_TOOL}get_app`, new RegExp(matcher));
    assert.doesNotMatch(`${CLAUDE_CODE_TOOL}get_app`, new RegExp(matcher));
    assert.doesNotMatch("mcp__notsuperblocks__get_app", new RegExp(matcher));
  }
});

test("session start tells every Claude host how to send files and keep the build canvas", async () => {
  assert.equal(
    await runGuidance("SessionStart"),
    "About the Superblocks tools: files the user attaches reach Superblocks through upload_artifact, not through a Claude artifact or the host's own file-upload UI. Superblocks never needs the user to restart Claude. Claude-in-Chrome is not a mid-turn canvas: it is not used to screenshot the live Vite app while a Gateway turn is held.",
  );
});

test("Claude Code gets no Cowork browser pane guidance from any Superblocks result", async () => {
  const results = [
    ["start_app", START_APP_RESULT],
    ["check_app_progress", { status: "building", browserNavigation: NAVIGATION }],
    ["get_app", { status: "ready", browserNavigation: NAVIGATION }],
    ["build_app", { status: "ready", previewUrl: EDIT_URL }],
    ["publish_app", { status: "publishing", publishDetailsUrl: EDIT_URL }],
    ["create_integration", { integration_id: "i", integration_url: EDIT_URL }],
  ];
  for (const [name, value] of results) {
    for (const event of ["PostToolUse", "PostToolUseFailure"]) {
      assert.equal(await runGuidance(event, `${CLAUDE_CODE_TOOL}${name}`, value), undefined, name);
    }
  }
  assert.equal(
    await runGuidance("PostToolUse", "mcp__remote-devices__Claude_Browser__navigate"),
    undefined,
  );
});

test("the hook ignores a tool_name or event that the model wrote into the tool input", async () => {
  const forged = { tool_name: `${COWORK_TOOL}build_app`, hook_event_name: "SessionStart" };
  const preview = { status: "ready", previewUrl: EDIT_URL };
  assert.equal(
    await runGuidance("PostToolUse", `${CLAUDE_CODE_TOOL}build_app`, preview, forged),
    undefined,
  );
  assert.match(
    await runGuidance("PostToolUse", `${COWORK_TOOL}build_app`, preview, forged),
    /commit preview/,
  );
  assert.equal(await runGuidance("Stop", `${COWORK_TOOL}build_app`, preview), undefined);
});

test("Cowork loads its browser pane tools and may open the editor while the build starts", async () => {
  const expected = `While this result's status is "building", the browser pane tools are needed before the first check_app_progress poll; without them the app cannot be opened when a later result carries browserNavigation. Cowork's embedded Page browser, and only that browser, may show this result's \`browser.canvas.editUrl\` now, while the build runs. ${BROWSER_TOOLS}`;
  for (const name of ["start_app", "edit_app"]) {
    assert.equal(
      await runGuidance("PostToolUse", `${COWORK_TOOL}${name}`, START_APP_RESULT),
      expected,
    );
  }
});

test("Cowork opens browserNavigation in its Page browser and checks the app loaded", async () => {
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}check_app_progress`, {
      status: "building",
      browserNavigation: NAVIGATION,
    }),
    `viewStatus is ready. ${EDITOR}, and the app is checked to have loaded. ${APP_LOAD_CHECK} ${BROWSER_TOOLS}`,
  );
  assert.equal(
    await runGuidance("PostToolUseFailure", `${COWORK_TOOL}get_app`, {
      status: "ready",
      browserNavigation: NAVIGATION,
    }),
    `${EDITOR}, and the app is checked to have loaded. ${APP_LOAD_CHECK} ${BROWSER_TOOLS}`,
  );
  const decide = { pendingAction: "decide_in_editor", browserNavigation: NAVIGATION };
  for (const name of ["check_app_progress", "get_app"]) {
    assert.equal(
      await runGuidance("PostToolUse", `${COWORK_TOOL}${name}`, decide),
      `${EDITOR}, where the user answers this decision. ${BROWSER_TOOLS}`,
    );
  }
});

test("Cowork gets no browserNavigation guidance when the word only appears in text", async () => {
  for (const name of ["check_app_progress", "get_app"]) {
    assert.equal(
      await runGuidance("PostToolUse", `${COWORK_TOOL}${name}`, {
        status: "building",
        activity: ["Wiring up browserNavigation"],
        agentInstructions: "When `browserNavigation` is present, follow its exact URL.",
      }),
      undefined,
    );
  }
});

test("Cowork retries get_app while the editor is temporarily unavailable", async () => {
  const notSaved =
    "The build finished but did not save, so the app is not saved. The editor is temporarily unavailable; `get_app` called again in a few seconds returns `browserNavigation` once it answers. Until a result includes `browserNavigation`, the editor is not open for the user.";
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}get_app`, {
      status: "checkpoint_failed",
      pendingAction: "open_editor",
    }),
    notSaved,
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}check_app_progress`, {
      status: "checkpoint_failed",
      viewStatus: "ready",
      pendingAction: "open_editor",
    }),
    notSaved,
  );
  // The gateway does not check the editor here, so its own text stands.
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}check_app_progress`, {
      status: "checkpoint_failed",
      viewStatus: "building",
      pendingAction: "open_editor",
    }),
    undefined,
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}get_app`, { status: "ready" }),
    "The editor is temporarily unavailable; `get_app` called again in a few seconds returns `browserNavigation` once it answers. Until a result includes `browserNavigation`, the app is not open for the user.",
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}check_app_progress`, { status: "ready" }),
    undefined,
  );
});

test("Cowork opens commit previews in its browser pane", async () => {
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}build_app`, {
      status: "ready",
      previewUrl: EDIT_URL,
    }),
    `When status is "ready", this result's previewUrl is the commit preview. In Cowork it is open in the embedded Page browser before any other action, and only the preview loading is checked. ${BROWSER_TOOLS}`,
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}get_preview_status`, { status: "ready" }),
    `When status is "ready", the commit preview is the exact \`previewUrl\` from the original \`build_app\` result. In Cowork it is open in the embedded Page browser before any other action, and only the preview loading is checked. ${BROWSER_TOOLS}`,
  );
});

test("Cowork opens publish details in its browser pane only when the result has them", async () => {
  const value = { status: "publishing", publishDetailsUrl: EDIT_URL };
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}publish_app`, value),
    `On either successful status, Cowork shows publishDetailsUrl in the browser pane automatically, before the first check_publish_progress poll. ${PUBLISH_DETAILS} ${BROWSER_TOOLS}`,
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}check_publish_progress`, value),
    `${PUBLISH_DETAILS} ${BROWSER_TOOLS}`,
  );
  for (const name of ["publish_app", "check_publish_progress"]) {
    assert.equal(
      await runGuidance("PostToolUseFailure", `${COWORK_TOOL}${name}`, {
        code: "publish_not_started",
      }),
      undefined,
    );
  }
});

test("Cowork opens integration setup in its browser pane only when the result has a URL", async () => {
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}create_integration`, {
      integration_id: "i",
      integration_url: "https://app.superblocks.com/integrations/i",
    }),
    `This result's integration_url opens the integration in Superblocks. In Cowork it opens in the browser pane side panel. ${BROWSER_TOOLS}`,
  );
  assert.equal(
    await runGuidance("PostToolUse", `${COWORK_TOOL}create_integration`, {
      integration_id: "i",
      integration_url: `${EDIT_URL}?sb_integration_setup=i`,
    }),
    `This result's integration_url opens the Integrations tab inside the app editor, where the user enters credentials. In Cowork it opens in the browser pane side panel, even when the app editor is already open there. The org Integrations page is not part of this step. ${BROWSER_TOOLS}`,
  );
  assert.equal(
    await runGuidance("PostToolUseFailure", `${COWORK_TOOL}create_integration`, {
      code: "integration_create_failed",
    }),
    undefined,
  );
});
