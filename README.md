# Chora: spatial reasoning for qualitative data

Chora is a browser-based tool for exploring small, multidimensional datasets
through direct manipulation. Score elements against bipolar dimensions, group
them into Collections, and explore the results through live-linked cartesian
and parallel-coordinate maps.

The method is informed by repertory-grid practice, but Chora is designed as a
looser workspace for qualitative reasoning: the dimensions, scores, labels,
and groupings can all evolve while you work. Chora runs entirely in your
browser and sends nothing to a server.

## Get started

- [Open Chora in your browser](https://maykawacode.github.io/chora/)
- Read the [Quick Start Guide](https://maykawacode.github.io/chora/quick-start.html)
  or the longer [Chora introduction and reference](GETTING_STARTED.md)

## Project status

Chora is pre-release software under active development. Active development on
`main` targets the browser version published at
[maykawacode.github.io/chora](https://maykawacode.github.io/chora/).

### Standalone macOS app (archived)

An earlier standalone macOS Electron app (Apple silicon, macOS 12 or later)
remains available as-is:

- **Download:** [`v0.1.0-beta.8` release](https://github.com/maykawacode/chora/releases/tag/v0.1.0-beta.8)
  (ad-hoc-signed `.dmg` with SHA-256 checksum)
- **Frozen source:** [`desktop-v0.1` branch](https://github.com/maykawacode/chora/tree/desktop-v0.1)
  (tagged `desktop-v0.1-final`)

Both versions read and write compatible `.chora` study files.

## Run from source

You will need Git, Node.js (24+), and npm.

```sh
git clone https://github.com/maykawacode/chora.git
cd chora
npm ci
npm run dev
```

## Check and build a change

```sh
npm run check
npm run web:build
npm run web:check
npm run site:check
```

`npm run web:preview` serves the production build from `dist-web/` locally.

## Feedback

- Use [Discussions](https://github.com/maykawacode/chora/discussions) for
  questions, examples, workflow ideas, and open-ended feedback.
- Use [Issues](https://github.com/maykawacode/chora/issues) for reproducible
  bugs and scoped improvements.
- Read [SUPPORT.md](SUPPORT.md) before sharing project files or sensitive
  research data.

Contributions are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Chora is available under the [MIT License](LICENSE.md).
