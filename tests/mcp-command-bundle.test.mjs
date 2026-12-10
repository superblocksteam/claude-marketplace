/** Exercises the compiled MCP command with a package that has distinct ESM and CJS entrypoints. */
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pathToFileURL } from "node:url";

import { McpCommandBundle } from "../.github/scripts/mcp-command-bundle.mjs";

test("the compiled MCP command loads the import entry of its nested external package", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "mcp-command-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const modules = join(root, "source/node_modules");
  const cli = join(modules, "@superblocksteam/cli");
  const command = join(cli, "dist/commands/mcp");
  const dependency = join(cli, "node_modules/open");
  mkdirSync(command, { recursive: true });
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(command, "serve.mjs"), 'import { launch } from "open"; export default launch;');
  writeFileSync(join(dependency, "package.json"), JSON.stringify({
    exports: { import: "./esm.mjs", require: "./cjs.cjs" },
  }));
  writeFileSync(join(dependency, "esm.mjs"), 'export const launch = "native-esm";');
  writeFileSync(join(dependency, "cjs.cjs"), 'module.exports = {};');
  writeFileSync(join(cli, "package.json"), JSON.stringify({ type: "module", oclif: { plugins: [] } }));
  writeFileSync(join(cli, "oclif.manifest.json"), JSON.stringify({ commands: { "mcp:serve": {} } }));

  const compiled = await McpCommandBundle.prepare(modules);
  assert.deepEqual([...compiled.packages], [realpathSync(dependency)]);
  const output = join(root, "packed/node_modules");
  cpSync(modules, output, { recursive: true });
  compiled.write(output);
  const { commands } = await import(pathToFileURL(join(output, "@superblocksteam/cli/dist/index.js")));
  assert.equal(commands["mcp:serve"], "native-esm");
});
