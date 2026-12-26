# Updater trust boundary — isolated 2.0 laboratory checkpoint

No change to runtime, Cloudflare, personal data, version number, or existing
manual-dispatch semantics. Existing owner repositories must install both
reviewed .github/workflows/update.yml and .github/scripts/stage-update.sh from
the same chosen commit. Those files are deliberately excluded from updater's
managed release paths; do not let downloaded source replace its own verifier.

## Trust model
- Resolve has a read-only GitHub token. The existing owner workflow/helper
  identifies the dispatch's exact owner base and current upstream main commit,
  checks the requested version (optional expected SHA must match main), and
  computes the Git SHA-1 of the whole selected staged tree. No downloaded
  application commands, npm scripts or test code run in this job.
- Test has a read-only GitHub token. It reconstructs this tree from the exact
  resolved commit and owner base, checks SHA, runs syntax/dependency/test steps.
  Test supplies only GitHub job success/failure; no test output, artifact,
  executable, staged index or commit is consumed by publish.
- Publish has a write GitHub token in a fresh runner. It independently fetches
  the immutable selected source and reconstructs the approved tree using the
  owner's already installed helper. It never executes downloaded application
  or test code, install scripts or npm. It creates a commit using Git
  commit-tree, checks the exact parent/tree, verifies the remote branch head and
  performs an ordinary fast-forward push; concurrent branch advancement fails.
  No force push. No runtime deployment is added.
- Git source blobs and file modes are checked against the index. The owner's
  .github, config, secrets and other root files remain untouched. Existing
  migration filenames and bytes are immutable; new migrations are additive.
  The overlay preserves unrelated owner files as before. Nonregular source and
  destination entries, unusual filenames, ambiguous version and changed tree
  are rejected.

## Remaining limits
This does not authenticate upstream independently of GitHub/main and owner
trust, nor prove upstream test honesty, cryptographic security, or CI runtime
isolation. Malicious test code still runs with a read-only token and ordinary
runner network access (there is no claim of egress sandbox). Owner must review
upstream, and secrets must never be committed to the owner repository.
GitHub action tags/dependencies are not yet fully immutable-pinned; a signed
manifest/trust-root and reproducible dependency set are a separate next step.
Same version reinstall is allowed as before; optional expected commit can pin
the owner-approved exact current main. If main changed, fail and reselect.
The remote branch head precheck plus ordinary fast-forward protects
concurrent advances; a concurrent deliberate history rewind is not an atomic
compare-and-swap. Use branch protection against history rewrites.
No remote D1 deployment or rollback safety is verified here.

## Local verification
Run node --test .github/scripts/test-stage-update.mjs from the repo.
The test creates disposable local repositories and exercises the actual trusted
helper, independent reconstruction, immutable owner paths and migrations,
version/tree/base/dirty checks, unsupported source/destination paths, and
the case where staged mutations pass the old git diff --quiet guard. Nothing
is pushed. The fixtures use no user configuration, keys, external calls or
real data. GitHub-hosted Actions execution itself remains unverified.
