#!/usr/bin/env node
import { readFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";

export function releasedWorkspaces(outputs, configuredPackages) {
  const result = [];
  for (const [key, value] of Object.entries(outputs)) {
    if (!key.endsWith("--release_created") || (value !== true && value !== "true")) continue;
    const workspace = key.slice(0, -"--release_created".length);
    if (!Object.hasOwn(configuredPackages, workspace) || !/^packages\/[a-z0-9-]+$/.test(workspace)) {
      throw new Error(`Unexpected release workspace: ${workspace}`);
    }
    result.push(workspace);
  }
  return result;
}

export async function publish(outputs, { root = process.cwd(), run = execFileSync } = {}) {
  const config = JSON.parse(await readFile(join(root, "release-please-config.json"), "utf8"));
  const workspaces = releasedWorkspaces(outputs, config.packages);
  if (workspaces.length === 0) throw new Error("No released packages in release output");
  // Validate all selected packages before publishing any of them.
  for (const workspace of workspaces) {
    const manifest = JSON.parse(await readFile(join(root, workspace, "package.json"), "utf8"));
    if (manifest.private) throw new Error(`Refusing to publish private package: ${workspace}`);
  }
  for (const workspace of workspaces) {
    const directory = await mkdtemp(join(tmpdir(), "lukso-release-"));
    try {
      // pnpm rewrites workspace: dependencies to publishable versions in the tarball.
      run("pnpm", ["pack", "--pack-destination", directory], { cwd: resolve(root, workspace), stdio: "inherit" });
      const archives = (await readdir(directory)).filter(name => name.endsWith(".tgz"));
      if (archives.length !== 1) throw new Error(`Expected one packed archive for ${workspace}`);
      // Use the npm CLI's OIDC support, not pnpm 9's token-based publisher.
      run("npm", ["publish", join(directory, archives[0]), "--access", "public", "--provenance", "--ignore-scripts", "--registry", "https://registry.npmjs.org"], { cwd: root, stdio: "inherit" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await publish(JSON.parse(await readFile(process.argv[2], "utf8")));
}
