# Husnexa Captionit

**A local-first captioning studio for Urdu, Punjabi and Arabic videos.** Drop in a clip, get word-timed captions in proper right-to-left Nastaliq, style them with one click, and save an MP4 that is ready for TikTok, Reels or Shorts.

[![CI](https://github.com/Husnexa/husnexa-captionit/actions/workflows/ci.yml/badge.svg)](https://github.com/Husnexa/husnexa-captionit/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Husnexa/husnexa-captionit)](https://github.com/Husnexa/husnexa-captionit/releases/latest)
[![License: MIT](https://img.shields.io/github/license/Husnexa/husnexa-captionit)](LICENSE)

[**Download for Windows**](https://github.com/Husnexa/husnexa-captionit/releases/latest) · [Features](#features) · [Run from source](#run-from-source) · [Build the installer](#build-the-installer)

![Captionit demo: the opening animation, then captions, templates and the timeline](docs/screenshots/demo.gif)

![The editor: video stage, caption lines and the layered timeline](docs/screenshots/02-editor.png)

## Features

- **Captions that follow the voice.** Gemini writes the text; a forced aligner (MMS) measures when every word is spoken. Lines it is unsure about are flagged "rough timing" so you know what to check. Works offline too with Whisper.
- **Urdu, Punjabi (Shahmukhi and Gurmukhi), Hindi, Quran Tilawat and Arabic Dua / Naat.** Quran mode matches what is recited against the bundled Tanzil text and shows the exact verse, reference and an Urdu translation.
- **Real Nastaliq typography.** Right-to-left editing, clickable word chips, find and replace across the clip, a Roman-to-Urdu keyboard, and your own `.ttf` / `.otf` fonts.
- **52 ready-made looks.** Brush and paper banners, poetry, drama, podcast, cinematic and retro styles, plus karaoke word highlight, filters, particles and frames. Save your own presets.
- **A layered timeline.** Captions, emojis, blur areas, video, voice-over and music, with snapping, multi-select, fades and music that lowers while someone speaks.
- **Framing tools.** 9:16, 1:1, 4:5 and 16:9, crop, blur or pixelate areas, face-following auto-reframe, and safe-zone guides for each app.
- **Bilingual captions.** Translate every line and show both languages.
- **One-click export.** Frame-by-frame MP4 (H.264) with the sound mix, export presets, several sizes in one go, and optional voice clean-up.
- **Private by design.** Projects live on your PC. The app goes online only for Gemini (transcription, translation, transliteration) and Pexels if you search stock footage.
- **Updates inside the app.** The desktop app checks GitHub Releases and offers an **Update now** button. Nothing is downloaded or installed until you press it.

| Style gallery | Style and effects |
| :---: | :---: |
| ![Templates](docs/screenshots/04-templates.png) | ![Style and effects](docs/screenshots/03-style-and-effects.png) |

## Install (Windows)

1. Open the [latest release](https://github.com/Husnexa/husnexa-captionit/releases/latest) and download `Husnexa-Captionit-Setup-<version>.exe`.
2. Run it. The installer is not code-signed yet, so Windows SmartScreen may ask you to confirm.
3. Start Husnexa Captionit. Later versions are offered inside the app.

Your clips and settings are kept in `%APPDATA%\Husnexa Captionit`, so updates never touch them.

### Setting up captions

Open **⋯ → System setup** to add a free [Gemini API key](https://aistudio.google.com/apikey) and, if you want exact word timing or offline captions, install the MMS aligner and Whisper from the same window.

## Run from source

Requires Node.js (current LTS) and npm.

```bash
npm install
npm run dev        # http://localhost:3000 (Express + Vite)
npm test           # unit tests
npm run lint       # type check
```

Copy `.env.example` to `.env` to set `GEMINI_API_KEY` (and optionally a Pexels key for stock footage). `.env` is git-ignored.

## Build the installer

```bash
npm run desktop       # build and open the Electron window
npm run desktop:exe   # Windows installer in dist-desktop/
```

`desktop:exe` raises the patch version when needed, so every build is an upgrade. To publish an update, commit your changes and run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\release-update.ps1 -Notes "What changed"
```

It builds the installer, pushes the version bump and creates a GitHub Release with the installer, its `.blockmap` and `latest.yml`.

## Tech

React 19, TypeScript, Tailwind CSS 4 and Vite on the front end; an Express server for transcription, alignment and media work; Electron with `electron-builder` and `electron-updater` for the Windows app; WebCodecs and ffmpeg for export. A deeper architecture guide is in [CLAUDE.md](CLAUDE.md), and design notes are in [docs/](docs/).

## Contributing and support

Questions or problems: email **[support@husnexa.pk](mailto:support@husnexa.pk)**.

Website: **[husnexa.pk/apps/captionit](https://husnexa.pk/apps/captionit/)**

Bug reports and ideas go to [Issues](https://github.com/Husnexa/husnexa-captionit/issues/new/choose); see [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Report security problems privately as described in [SECURITY.md](SECURITY.md). Changes per version are in the [changelog](CHANGELOG.md).

## License

The code in this repository is released under the [MIT License](LICENSE). You may use, copy, modify and distribute it, including commercially, as long as the copyright notice and licence text stay with it. The software is provided "as is", without warranty.

Bundled third-party material keeps its own licence: the Quran text and translation (see [public/quran/README.md](public/quran/README.md)), the UI and caption fonts (SIL Open Font License), and the MediaPipe face-detector model (Apache-2.0).

## Author

Made by **M. Husnan**.
