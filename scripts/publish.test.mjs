import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publish, releasedWorkspaces } from "./publish.mjs";

test("release flags are explicit and workspaces are allowlisted", () => {
  const configured = { "packages/one": {}, "packages/two": {} };
  assert.deepEqual(releasedWorkspaces({ "packages/one--release_created": "false", "packages/two--release_created": "true" }, configured), ["packages/two"]);
  assert.deepEqual(releasedWorkspaces({ "packages/one--release_created": true }, configured), ["packages/one"]);
  assert.throws(() => releasedWorkspaces({ "../../escape--release_created": true }, configured));
  assert.throws(() => releasedWorkspaces({ "packages/unknown--release_created": true }, configured));
});

test("packs selected workspaces with pnpm, publishes tarballs with npm, and stops on failure", async () => {
  const root = await mkdtemp(join(tmpdir(), "publisher-test-"));
  try {
    const packages = { "packages/one": {}, "packages/two": {} };
    await writeFile(join(root, "release-please-config.json"), JSON.stringify({ packages }));
    for (const name of Object.keys(packages)) {
      await mkdir(join(root, name), { recursive: true });
      await writeFile(join(root, name, "package.json"), JSON.stringify({ name: name.replace("packages/", "@test/"), version: "1.0.0" }));
    }
    const calls = [];
    const run = (command, args, options) => {
      calls.push([command, args, options.cwd]);
      if (command === "pnpm") writeFileSync(join(args[2], "package.tgz"), "synthetic");
    };
    const outputs = { "packages/one--release_created": true, "packages/two--release_created": "true" };
    await publish(outputs, { root, run });
    assert.deepEqual(calls.map(call => call[0]), ["pnpm", "npm", "pnpm", "npm"]);
    assert.equal(calls[0][2], join(root, "packages/one"));
    assert.equal(calls[2][2], join(root, "packages/two"));
    for (const call of [calls[1], calls[3]]) {
      assert.equal(call[1][0], "publish");
      assert.match(call[1][1], /package\.tgz$/);
      assert.ok(call[1].includes("--provenance"));
      assert.ok(call[1].includes("--ignore-scripts"));
    }
    let attempts = 0;
    await assert.rejects(publish(outputs, { root, run: (command, args) => {
      if (command === "pnpm") writeFileSync(join(args[2], "package.tgz"), "synthetic");
      else { attempts++; throw new Error("registry rejected"); }
    } }), /registry rejected/);
    assert.equal(attempts, 1);
    await assert.rejects(publish({}, { root, run }), /No released packages/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
