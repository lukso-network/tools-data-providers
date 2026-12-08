# Release credentials and npm trusted publishing

## Boundaries

- `validation` runs on PRs and main with read-only repository permission, no
  provider secrets, no OIDC permission, and no persisted checkout credentials.
  It builds and runs mocked/unit tests and Foundry tests. The `*-real.spec.ts`
  provider tests are deliberately excluded here, not removed from main testing.
- `release-please` runs only on main pushes after validation. Provider secrets
  are injected only into its two test steps. It manages releases and documentation.
- `npm-publish` runs only after a successful main release job reports a release.
  It uses the GitHub `npm` environment, read-only contents permission, and
  `id-token: write`. It has no provider secrets or npm token. Node 22.14.0 and
  npm 11.6.4 provide npm's OIDC support. pnpm packs workspace dependencies;
  npm publishes the resulting tarballs with provenance.

Release outputs are passed through an environment variable and written with
quoted printf. No release-note text is inserted into shell source.

## One-time administrator setup (required before the first release)

1. In GitHub, configure the `npm` environment to allow deployments from `main`
   only; add required reviewers if desired. Protect `main` with required PR
   review/checks. YAML cannot configure these repository protections.
2. In each published npm package's Settings → Trusted Publisher, select GitHub
   Actions and set:
   - Organization: `lukso-network`
   - Repository: `tools-data-providers`
   - Workflow filename: `release.yml` (not its full path)
   - Environment: `npm`
   - Allow direct `npm publish` if the settings offer an allowed-actions choice.
3. Use the actual `name` in each package's `package.json`, not the directory
   name. Current names under the `@lukso/` scope: `data-provider-base`,
   `data-provider-cascade`, `data-provider-fetcher`, `data-provider-ipfs-http-client`,
   `data-provider-metadata`, `data-provider-pinata`, `data-provider-queries`,
   `data-provider-sense`, `data-provider-urlresolver`, and `data-provider-vue`.
4. After successful trusted publication, remove the obsolete `NPM_TOKEN` secret
   and revoke any remaining token at npm. The workflow no longer reads it.

Existing release configuration has a mismatch: `packages/data-provider-react`
actually names `@lukso/data-provider-metadata`, while a separate configured
`packages/data-provider-metadata` directory does not exist. This change does not
rename packages or invent a release target. The publisher validates selected
paths before uploading anything and fails if a selected package is missing.
Resolve the historical package identity separately before releasing those targets.

## Test-only secrets retained

- `TEST_PINATAAPIKEY`, `TEST_PINATASECRETAPIKEY`, `TEST_PINATAJWTKEY`: Pinata.
- `TEST_INFURA_API_KEY_NAME`, `TEST_INFURA_API_KEY`, `TEST_INFURA_GATEWAY`: Infura
  credentials and gateway configuration.
- `TEST_SHARED_KEY`: authentication to the Universal Profile upload proxy.

These are needed only by the live tests. Their values and scopes were not read.
`GITHUB_TOKEN` is the automatic GitHub job token, not a provider credential.

## Verification

```sh
python3 scripts/test-release-workflow.py
node --test scripts/publish.test.mjs
actionlint -shellcheck= .github/workflows/release.yml
```

The offline checks exercise literal release-output handling with shell canaries,
PR permission boundaries, OIDC placement, explicit release flags, selected
workspace validation, multi-package packing/publication calls, and failure
propagation. They do not make registry writes or contact upload providers.

After merge, verify the npm-side trust with an intentional release. A local
check or dry run cannot prove that npm has accepted the OIDC configuration.

Reference: https://docs.npmjs.com/trusted-publishers/
