# Changelog

All notable changes to Husnexa Captionit. Versions are published as [GitHub Releases](https://github.com/Husnexa/husnexa-captionit/releases). Older history is in the git log.

## 1.2.50

### Fixed
- Typing a space in a caption and pausing no longer deletes the space or moves the cursor.
- Typing a start or end time no longer disturbs the neighbouring captions, and Undo restores them.
- Opening a project file asks first, keeps the open project's own video, and brings back every setting (logo, music and voice levels, added titles, mirror and more).
- Files the player cannot open (such as AVI) are announced before they are added, and their real length is read from the file.
- Closing the app or installing an update saves the last edit first, and asks when an upload, caption run or video export is still going. Helper programs stop with the app.
- Long videos: export mixes the sound in pieces, keeps its frames while it runs and checks for free disk space; offline captions get more time.
- A deleted project cannot come back, and a font upload cannot replace a font that came with the app.

### Added
- Cancel upload / Stop button on the progress card.
- System setup opens by itself when FFmpeg is missing or an engine still needs setting up, with plain messages.
- The update card can be hidden at every step.

### Changed
- New opening music: santoor, tanpura, soft tabla and warm strings. The opening now lasts 4 seconds (was 3) and no longer waits on an empty screen while the logo is unpacked.
- Uploads can be up to 2 GB (was 250 MB).

### Security
- The app's local server refuses requests from other websites and from domains pointed at this computer.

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
