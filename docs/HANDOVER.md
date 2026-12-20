# Release handover

**Branch** `integration/final`. Use `git rev-parse HEAD` for the tip. The integration starts at `d09a7af` with M1 already merged. Merge commits `23347e8` and `61bda61` preserve the M2 and M3 histories.

The release candidate binds the production WalletFactory to MultiSigAccount, deploys the pinned EntryPoint and DemoToken, and connects React directly to the ERC-4337 client modules. Changes cover the factory and deployment script, the Node demo and check commands, the React wallet and proposal flow, and GitHub Actions. Phase 0 remains available as a test-only probe.

The pinned Node/npm `npm run check` passed 81 Forge and six JavaScript tests, ABI and format checks, Vite build, the Phase 0 probe, and the production ETH/TKN Alto run. Review the final report for the latest verification and outstanding release gates.

Next, complete the Chrome and actual MetaMask verification, reconcile the original university sources if supplied, and confirm the candidate's Actions run before updating main.
