# Contributing to Beyond-CodeTab

Thanks for helping improve code and Markdown tabs in Obsidian. Use [GitHub Issues](https://github.com/volmodaoist/Beyond-CodeTab/issues/new/choose) for bugs and feature requests. For usage questions, open an issue and include the relevant Markdown example.

## Report a bug

Include the plugin version or source commit, Obsidian version, operating system, theme, and whether the note uses Reading view, Live Preview, or Source mode. Provide the smallest Markdown block that reproduces the problem and the steps to reproduce it. A screenshot or short recording helps with layout issues.

Remove private note content, Vault paths, and credentials before attaching examples. Include relevant errors from the Obsidian developer console if available.

## Develop locally

```bash
npm ci
make check
make install vault="/path/to/test-vault"
```

Use Node.js 24 LTS (the same version line as CI). ESLint uses the official `eslint-plugin-obsidianmd` recommended configuration for plugin TypeScript, `manifest.json`, `package.json`, and `LICENSE`. Node tooling and test scripts keep their own JavaScript rules; Prettier handles formatting. CSS scanner advisories and checks on published release assets remain separate from ESLint.

`pnpm lint` formats and checks first-party code; `pnpm lint:fix` applies fixes and `pnpm lint:check` checks without writing. The same scripts work with `npm run`.

Use a test Vault for development. The installer preserves settings and backs up old plugin files. Disable and re-enable the plugin after copying a build.

`make test-obsidian` runs the existing desktop UI regression in isolated temporary Vaults. `make demos` records the README GIFs and needs FFmpeg. See the [test guide](tests/test-guide.md) and [recording guide](docs/assets/demos/README.md).

## Pull requests

Explain the concrete problem, the resulting behavior, and how you checked the change. Follow [AGENTS.md](AGENTS.md) for source style, component responsibilities, and commit message requirements. Run `make lint-fix` and `make check`; run the relevant real Obsidian regression when changing editing, rendering, or navigation.

Before committing, write the final commit message to a temporary file and run:

```bash
python3 .github/workflows/check-commit.py /path/to/commit-message.txt
git commit --file /path/to/commit-message.txt
```

Keep source attribution and license files. Update the affected user or API documentation when behavior changes. Architecture decisions belong in [evolution-history.md](docs/evolution-history.md).

## Publish a release

Update `manifest.json`, `package.json` and `package-lock.json` to the same new `x.y.z` version. Record the changes under that version in `docs/evolution-history.md`. Commit the release changes on `main`, then run:

```bash
make release
```

This runs the local checks, tags the current commit with the manifest version (no `v` prefix) and atomically pushes `main` and the tag to `volmodaoist/Beyond-CodeTab`. The existing GitHub Actions workflow builds and publishes the release with the installable files and API declarations. The release title uses `v` (e.g. `v3.0.0`); its body is empty, without generated changelog links. A local GitHub CLI login is not required. If the run fails after the tag is pushed, inspect or retry the workflow rather than moving the tag.
