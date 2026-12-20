# Release handover

**Release branch** `codex/oracle-ipfs`, based on the verified wallet release `7e1aba5`. The implementation commits are `e33c8de` for the oracle and `aef63e6` for receipt storage and CI. Use `git rev-parse HEAD` for the current tip.

**Completed** Chainlink-compatible Solidity reader, simulated Anvil quotes, indicative USD display, local Kubo receipt archiving, browser CID verification, and the two remaining rubric entries. The changes are in contracts, scripts, src, Vite configuration, the dependency lock, CI and docs. Run `git diff --stat 7e1aba5..HEAD` for the full file list.

**Verified** `npm run check -- --ipfs` passed 83 Forge tests, six JavaScript tests, the build and actual Anvil, Alto and Kubo checks. The compiled browser confirmed stale-price handling and a two-context receipt exchange. The Solidity reader also passed a read-only simulation against the published Sepolia Chainlink feed. Commands and recorded evidence are in the [release report](reports/FINAL_RELEASE_REPORT.md).

Check the release SHA and CI with `git ls-remote --heads origin main` and `gh run list --branch main --limit 1`. Reproduce the local demo with the [README](../README.md#start-the-demo).
