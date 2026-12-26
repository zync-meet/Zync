# Changelog

All notable changes to Zync are documented here. Zync follows
[Semantic Versioning](https://semver.org/) and the release workflow tags
`vX.Y.Z`.

## [Unreleased]

### Security
- Hardened the architecture-analysis quota system (Redis-backed per-user
  weekly generation cap, refund-on-failure).
- Removed hardcoded encryption-key fallbacks; production now requires
  `MASTER_ENCRYPTION_KEY` / `ENCRYPTION_KEY`.
- Required auth on file uploads and added a strict allowlist.
- Locked down Firestore/Storage rules to ownership-scoped access.
- Removed self-serve GitHub collaborator auto-grant.
- Removed the public static uploads mount.

- Signed-in people can no longer attach any repository to a project they are in.
- Only a person's own old photo is deleted when they choose a new one.
- The server no longer looks up where people are from their internet address.

### Changed
- The first page shows three times sooner on a slow phone.
- The server needs half the memory, and answers hundreds of people at once.
- Every page can be used with the keyboard and a screen reader (WCAG 2.2 AA).

### Fixed
- Login with LinkedIn: our secret was missing in the request, so it never worked.
- The country code of a phone number was replaced at the next visit.
- Repaired Kilo JSON parsing when the model emits stray prose quotes.
- Themed React Flow controls and tech icons for dark mode.
- Extended the architecture queue timeout to 120s.

### Added
- Architecture agent chat via the Kilo gateway.
- Frontend unit tests now run under Vitest (previously unwired).
