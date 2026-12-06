# AGENTS.md — Repository Rules for All AI Coding Agents

Read [CLAUDE.md](./CLAUDE.md) for the full architecture guide, file map, and conventions.

## Windows Shell & Verification

- In Windows PowerShell, use `npm.cmd` and `npx.cmd` (execution policy may block `npm.ps1` / `npx.ps1`).
- Verify code changes before building:
  - `npm.cmd test`
  - `npx.cmd tsc --noEmit`

## Desktop Build & Release Rule

- When asked to **ready the build**, **rebuild**, or **build the desktop app**, **always** run:
  ```powershell
  npm.cmd run desktop:exe
  ```
- This is the only supported release build command: it runs `scripts/bump-version.ts`, `vite build`, `build:server`, `electron-builder --win --config electron-builder.json` (`"target": ["nsis"]`), and `scripts/clean-old-desktop-builds.mjs` to output **`dist-desktop/Husnexa-Captionit-Setup-<version>.exe`** (no spaces, so it matches `latest.yml` after a GitHub upload).
- The command passes `--publish never`: it never uploads. It also writes `dist-desktop/latest.yml`, which in-app updates need (see CLAUDE.md, A13).
- **Do NOT** build a portable `.exe`, pass `--dir` to `electron-builder`, or stop at `predesktop` / `dist-desktop/win-unpacked` when a build is requested.
- If `scripts/bump-version.ts` updates `package.json` and `package-lock.json` and you are asked to commit/finalize, keep the committed version aligned with the built installer.
