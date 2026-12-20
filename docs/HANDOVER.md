# Release handover

**Branch** `integration/final`. The final runtime change is `d0bfd2c297b59713291338988ed7598b94b371f3`. Use `git rev-parse HEAD` for the tip including documentation. The branch starts from `d09a7af`, which already contains M1. Merges `23347e8` and `61bda61` preserve M2 and M3.

**Completed** Production deployment, live React and ERC-4337 integration, signed gas preflight, resumable receipt checks, defensive file import limits, CI and grading traceability. The changes are in contracts, scripts, src, test/browser, .github/workflows and docs. Run `git diff --stat d09a7af..HEAD` for the full file list.

**Verified** `npm run check` passed format, ABI, compile, 81 Forge tests, six JS tests, Vite and both Anvil/Alto checks. Chrome passed the two-owner ETH and TKN demo, failed execution, event updates and 390 px navigation. The [release report](reports/FINAL_RELEASE_REPORT.md) records the exact results and limits.

**Open** Cross-check the original standalone project spec if supplied. Complete actual MetaMask onboarding in a disposable profile if authorized. Confirm GitHub Actions for the final candidate and then advance main to the same tested commit.
