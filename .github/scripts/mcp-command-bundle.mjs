/** Builds the MCP command from CLI releases that publish individual command modules. */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

import { build } from "esbuild";

/** These packages discover command plugins, launch executables, or load assets and hooks from disk. */
const ON_DISK = /^(@grpc\/grpc-js|@oclif\/core|import-in-the-middle|libpg-query|open|playwright|playwright-core|require-in-the-middle)(\/|$)/;

export class McpCommandBundle {
  #root;
  #cli;
  #code;
  #licenses = [];
  #packages = new Set();

  /** Prebundled CLI releases already provide their own command index. */
  static async prepare(dependencies) {
    const root = realpathSync(dependencies);
    const cli = join(root, "@superblocksteam/cli");
    const command = join(cli, "dist/commands/mcp/serve.mjs");
    if (!existsSync(command)) return undefined;
    const bundle = new McpCommandBundle(root, cli);
    await bundle.#compile(command);
    return bundle;
  }

  constructor(root, cli) {
    this.#root = root;
    this.#cli = cli;
  }

  /** Installed dependencies whose original layout the MCP command needs at runtime. */
  get packages() {
    return this.#packages;
  }

  #checkedPath(path) {
    const file = realpathSync(path);
    if (!file.startsWith(this.#root + sep)) throw new Error("Dependency symlink escapes node_modules.");
    return file;
  }

  #packageRoot(file) {
    const parts = relative(this.#root, file).split(sep);
    const start = parts.lastIndexOf("node_modules") + 1;
    const end = start + (parts[start].startsWith("@") ? 2 : 1);
    return join(this.#root, ...parts.slice(0, end));
  }

  #externalPackages(context) {
    context.onResolve({ filter: ON_DISK }, async (args) => {
      if (args.pluginData?.resolvingExternal) return;
      const result = await context.resolve(args.path, {
        importer: args.importer,
        kind: args.kind,
        resolveDir: args.resolveDir,
        pluginData: { resolvingExternal: true },
      });
      if (result.errors.length) return { errors: result.errors };
      const file = this.#checkedPath(result.path);
      this.#packages.add(this.#packageRoot(file));
      const path = relative(join(this.#cli, "dist"), file).split(sep).join("/");
      return { path: path.startsWith(".") ? path : "./" + path, external: true };
    });
  }

  async #compile(command) {
    const result = await build({
      absWorkingDir: this.#root,
      stdin: {
        contents: 'import Serve from "./serve.mjs"; export const commands = { "mcp:serve": Serve };',
        resolveDir: dirname(command),
      },
      outfile: join(this.#cli, "dist/index.js"),
      bundle: true,
      format: "esm",
      platform: "node",
      target: "node24",
      write: false,
      metafile: true,
      banner: { js: 'import { createRequire as makeRequire } from "node:module"; const require = makeRequire(import.meta.url);' },
      plugins: [{ name: "package-runtime-files", setup: (context) => this.#externalPackages(context) }],
    });
    const sources = Object.keys(result.metafile.inputs).filter((path) => path !== "<stdin>");
    const packages = new Set(sources.map((path) => this.#packageRoot(this.#checkedPath(resolve(this.#root, path)))));
    for (const path of [...packages].sort()) {
      for (const entry of readdirSync(path, { withFileTypes: true })) {
        if (!entry.isFile() || !/^(licen[cs]e|notice|copying)([.-]|$)/i.test(entry.name)) continue;
        const file = this.#checkedPath(join(path, entry.name));
        this.#licenses.push(relative(this.#root, file) + "\n\n" + readFileSync(file, "utf8"));
      }
    }
    this.#code = result.outputFiles[0].contents;
  }

  /** Preserves the CLI bootstrap and registers only the command the plugin invokes. */
  write(destination) {
    const cli = join(destination, "@superblocksteam/cli");
    const metadataPath = join(cli, "package.json");
    const metadata = JSON.parse(readFileSync(metadataPath, "utf8"));
    metadata.oclif.plugins = [];
    writeFileSync(metadataPath, JSON.stringify(metadata, null, 2) + "\n");
    const manifestPath = join(cli, "oclif.manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.commands = { "mcp:serve": manifest.commands["mcp:serve"] };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
    mkdirSync(join(cli, "dist"), { recursive: true });
    writeFileSync(join(cli, "dist/index.js"), this.#code);
    writeFileSync(join(cli, "THIRD-PARTY-NOTICES.txt"), this.#licenses.join("\n\n"));
  }
}
