# Changelog

All notable changes to Husnexa Captionit. Versions are published as [GitHub Releases](https://github.com/Husnexa/husnexa-captionit/releases). Older history is in the git log.

## 1.2.49

### Added
- Soft original music with the opening animation, timed to the clapper. It fades out when the opening ends or is skipped.
- The logo in the top bar claps lightly every four seconds. Nothing runs in between, and it is off in hidden windows and with `prefers-reduced-motion`.

## 1.2.48

- Maintenance release used to verify the in-app update path from 1.2.47.

## 1.2.47

### Added
- **In-app updates (desktop app).** The app checks GitHub Releases shortly after start and every six hours. A card offers **Update now**, shows download progress, then **Restart & install**. A **Check for updates** line is in the ⋯ menu. Nothing downloads or installs without the button.
- One-command release script, `scripts/release-update.ps1`.
- README, screenshots, MIT licence.

### Changed
- The Windows installer is now named `Husnexa-Captionit-Setup-<version>.exe` so the update feed can find it.
- Header fits at 1024 px and wider; the step pills show from 1540 px, and "Next: Save video" covers narrower windows.
- Keyboard focus is visible on timecode, search, frame-shape and toggle controls.
- Small text is at least 11 px, small controls are at least 24 px, and secondary text and primary buttons have stronger contrast.
- Caption line badges (`#1`) are real buttons that seek the video, so they work from the keyboard.
- Plain icons replace emoji and sparkles on ordinary buttons; transitions animate named properties and `prefers-reduced-motion` stops pulsing animations.
- The home screen no longer opens with a "Welcome back" headline.
