# Contributing to Zync

Thank you for helping! Everybody who takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

## Start

1. Look for an [issue](https://github.com/zync-meet/Zync/issues), for example one labelled `good first issue`. For something new, open an issue first, so nobody works for nothing. Typos need none.
2. [Run Zync on your computer](docs/LOCAL_DEV.md). It needs no accounts and no keys.
3. Read [how Zync works](docs/architecture/ARCHITECTURE.md): ten minutes that save hours.
4. Follow the [workflow](docs/guides/contribution_workflow.md) from branch to merge.

Found a security hole? Do not open an issue; see [SECURITY.md](SECURITY.md).

## Commit message convention

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): what it does now`.

```
fix(chat): show a message only once after a lost connection
```

Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `ci`, `chore`. The scope can be left out.

## What we look for

- **One thing per pull request.** Small ones are read sooner.
- **A test** that fails without your change.
- **Honest behaviour.** When something fails, the app says so in plain words. It never shows made-up data.
- **Rights are checked on the server**, with every read and change, not only in the web app.
- **Everyone can use it:** every button has a name, everything works with the keyboard, and colours can be read in both themes. `tests/accessibility.spec.ts` checks new pages when you add them there.
- **What is there already.** Buttons, windows and menus are in `src/components/ui`, requests go through `src/lib/api-request.ts`, and questions like "Really delete?" through `useConfirm`.
- **Comments say why**, not what. The code says what.
- **Packages** only when they save much more than they weigh.

## Your code

By contributing you agree that your work is published under Zync's [license](LICENSE) (AGPL-3.0). The rules for maintainers are in [GOVERNANCE.md](GOVERNANCE.md).
