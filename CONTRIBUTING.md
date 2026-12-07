# Contributing

Thanks for your interest in Husnexa Captionit. Bug reports, ideas and pull requests are welcome.

## Reporting a problem

Open an [issue](https://github.com/Husnexa/husnexa-captionit/issues/new/choose) and include:

- the app version (⋯ menu, or the installer file name),
- what you did, what you expected and what happened,
- a screenshot or a short clip if it helps, and the language you were captioning.

Do not paste API keys or private videos into an issue.

## Setting up

```bash
npm install
npm run dev        # http://localhost:3000
npm run lint       # type check
npm test           # unit tests
```

Node.js (current LTS) is required. The architecture guide in [CLAUDE.md](CLAUDE.md) explains how the pieces fit.

## Pull requests

- Keep a change focused on one thing and explain why it is needed.
- Run `npm run lint` and `npm test` first; CI runs both on every pull request.
- Add or update a test when you change logic in `src/utils/` or `src/server/`.
- Match the existing style. New UI uses the theme tokens (`bg-panel`, `text-ink`, `text-on-accent`), keeps text at 11 px or larger and gives every control a visible keyboard focus.
- Do not commit secrets, `.env`, or user media. Do not edit `package.json`'s version by hand; `npm run desktop:exe` raises it.

By contributing you agree that your work is released under the [MIT License](LICENSE).
