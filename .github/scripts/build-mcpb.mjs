import { execFileSync } from "node:child_process";
import {
  constants,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";

import { packExtension } from "@anthropic-ai/mcpb/cli";

import { Channel } from "./channels.mjs";
import { McpCommandBundle } from "./mcp-command-bundle.mjs";

async function copyRuntimeDependencies(dependencies, destination) {
  const cli = join(dependencies, "@superblocksteam/cli");
  const command = await McpCommandBundle.prepare(dependencies);
  const pending = [cli, ...(command?.packages ?? [])];
  const docs = join(dependencies, "@superblocksteam/sdk-api");
  if (command && existsSync(docs)) pending.push(docs);
  const copied = new Set();
  while (pending.length) {
    const source = realpathSync(pending.pop());
    if (copied.has(source)) continue;
    if (!source.startsWith(`${dependencies}${sep}`)) {
      throw new Error("Dependency symlink escapes node_modules.");
    }
    const metadata = JSON.parse(readFileSync(join(source, "package.json"), "utf8"));
    const documentationOnly = source === join(dependencies, "@superblocksteam/sdk-api");
    cpSync(source, join(destination, relative(dependencies, source)), {
      recursive: true,
      dereference: true,
      mode: constants.COPYFILE_FICLONE,
      filter: (path) => {
        const resolved = realpathSync(path);
        if (!resolved.startsWith(`${dependencies}${sep}`)) {
          throw new Error("Dependency symlink escapes node_modules.");
        }
        if (relative(source, path).split(sep)[0] === "node_modules") return false;
        return !documentationOnly || statSync(path).isDirectory() || /\.(json|md|txt)$/.test(path);
      },
    });
    copied.add(source);
    if (documentationOnly || (command && source === cli)) continue;
    const required = { ...metadata.dependencies };
    if (source === cli) {
      delete required["@superblocksteam/sdk"];
      for (const name of metadata.oclif?.plugins ?? []) required[name] = "*";
    }
    for (const name of new Set([
      ...Object.keys(required),
      ...Object.keys(metadata.optionalDependencies ?? {}),
    ])) {
      let parent = source;
      let dependency;
      while (parent.startsWith(dependencies) || parent === dirname(dependencies)) {
        const candidate = join(parent, "node_modules", name);
        if (existsSync(join(candidate, "package.json"))) {
          dependency = candidate;
          break;
        }
        parent = dirname(parent);
      }
      if (dependency) pending.push(dependency);
      else if (name in required) throw new Error(`Missing runtime dependency: ${name}`);
    }
  }
  command?.write(destination);
}

if (process.argv.length !== 5) {
  throw new Error(
    "Usage: node build-mcpb.mjs <installed-plugin-directory> <output-directory> <channel>",
  );
}
const plugin = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
const channel = Channel.named(process.argv[4]);
const cliRoot = join(plugin, "node_modules/@superblocksteam/cli");
const icon = join(plugin, ".claude-plugin/icon.png");
if (!existsSync(join(cliRoot, "bin/run.js"))) {
  throw new Error("Install the plugin's CLI dependency before building its MCPB.");
}
if (!existsSync(icon)) {
  throw new Error("Add the plugin icon at .claude-plugin/icon.png before building its MCPB.");
}
const cli =JSON.parse(readFileSync(join(cliRoot, "package.json"), "utf8"));
if (typeof cli.version !== "string" || !/^[0-9][0-9A-Za-z.+-]*$/.test(cli.version)) {
  throw new Error("CLI version contains unsafe filename characters.");
}
const pluginManifest = JSON.parse(readFileSync(join(plugin, ".claude-plugin/plugin.json"), "utf8"));
const displayName = channel.displayName(pluginManifest.displayName);
const stem = `superblocks-${channel.name}-${cli.version}-${process.platform}-${process.arch}`;
const bundlePath = join(output, `${stem}.mcpb`);
const zipPath = join(output, `${stem}.zip`);
if (existsSync(bundlePath) || existsSync(zipPath))
  throw new Error("Release artifacts already exist.");
const directory = mkdtempSync(join(tmpdir(), "superblocks-mcpb-build-"));
const bundle = join(directory, "bundle");
const cowork = join(directory, "cowork");
mkdirSync(output, { recursive: true });
mkdirSync(join(bundle, "scripts"), { recursive: true });
try {
  cpSync(join(plugin, "scripts/launch-mcp.mjs"), join(bundle, "scripts/launch-mcp.mjs"));
  cpSync(join(plugin, "LICENSE"), join(bundle, "LICENSE"));
  cpSync(join(plugin, "README.md"), join(bundle, "README.md"));
  cpSync(icon, join(bundle, "icon.png"));
  const dependencies = realpathSync(join(plugin, "node_modules"));
  await copyRuntimeDependencies(dependencies, join(bundle, "node_modules"));
  const manifest = {
    manifest_version: "0.3",
    name: pluginManifest.name,
    display_name: displayName,
    version: cli.version,
    description: "Build, import, and manage Superblocks applications with browser sign-in.",
    author: pluginManifest.author,
    homepage: pluginManifest.homepage,
    icon: "icon.png",
    tools_generated: true,
    compatibility: { platforms: [process.platform], runtimes: { node: ">=24" } },
    server: {
      type: "node",
      entry_point: "scripts/launch-mcp.mjs",
      mcp_config: {
        command: "node",
        args: ["${__dirname}/scripts/launch-mcp.mjs"],
        env: { NODE_DEBUG: "gateway" },
      },
    },
  };
  writeFileSync(join(bundle, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  if (!(await packExtension({ extensionPath: bundle, outputPath: bundlePath, silent: false }))) {
    throw new Error("MCPB packing failed; see the packer output above.");
  }
  // Cowork asks the user with its own question form and sends the answer back,
  // so its copy tells the MCP to accept that answer for the decision it showed.
  // The standalone bundle leaves this off, so Claude Desktop chat keeps its card.
  manifest.server.mcp_config.env.GATEWAY_HOST_COLLECTS_APPROVALS = "true";
  writeFileSync(join(bundle, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const coworkBundle = join(directory, "cowork.mcpb");
  if (!(await packExtension({ extensionPath: bundle, outputPath: coworkBundle, silent: false }))) {
    throw new Error("Cowork MCPB packing failed; see the packer output above.");
  }
  mkdirSync(join(cowork, ".claude-plugin"), { recursive: true });
  writeFileSync(
    join(cowork, ".claude-plugin/plugin.json"),
    `${JSON.stringify({ ...pluginManifest, displayName, version: cli.version, description: manifest.description, mcpServers: "./superblocks.mcpb" }, null, 2)}\n`,
  );
  cpSync(icon, join(cowork, ".claude-plugin/icon.png"));
  cpSync(join(plugin, "skills"), join(cowork, "skills"), { recursive: true });
  cpSync(join(plugin, "hooks"), join(cowork, "hooks"), { recursive: true });
  cpSync(join(plugin, "README.md"), join(cowork, "README.md"));
  cpSync(join(plugin, "LICENSE"), join(cowork, "LICENSE"));
  cpSync(coworkBundle, join(cowork, "superblocks.mcpb"), { mode: constants.COPYFILE_FICLONE });
  execFileSync(
    "python3",
    [
      "-c",
      `import pathlib, sys, zipfile
root = pathlib.Path(sys.argv[1])
with zipfile.ZipFile(root / 'superblocks.mcpb') as bundle:
    if len(bundle.infolist()) > 5000:
        raise SystemExit('MCPB bundle exceeds 5000 entry budget')
    if sum(entry.file_size for entry in bundle.infolist()) > 200_000_000:
        raise SystemExit('MCPB bundle exceeds 200 MB size budget')
files = []
for path in sorted(root.rglob('*')):
    if path.is_symlink():
        raise SystemExit('Cowork archive cannot contain symlinks')
    if path.is_file():
        files.append(path)
if sum(path.stat().st_size for path in files) > 200_000_000 or len(files) > 5000:
    raise SystemExit('Cowork plugin exceeds upload limits')
with zipfile.ZipFile(sys.argv[2], 'x', compression=zipfile.ZIP_DEFLATED) as archive:
    for path in files:
        archive.write(path, path.relative_to(root))
`,
      cowork,
      zipPath,
    ],
    { stdio: "inherit" },
  );
  console.log(bundlePath);
  console.log(zipPath);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
