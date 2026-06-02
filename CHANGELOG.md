# Changelog

All notable changes to `@jettson/sdk` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this
project adheres to [Semantic Versioning](https://semver.org/).

## [0.1.0] — 2026-05-14

### Added
- Initial public release of the Jettson Node SDK.
- `jettson.agents.spawn()` — spawn an agent on a sandboxed Jettson machine.
- `jettson.agents.wait()` — poll until an agent run reaches a terminal state.
- `jettson.agents.get()`, `jettson.agents.list()`, `jettson.agents.cancel()`.
- `jettson.memory.*` — read/write persistent agent memory.
- Typed error classes and zero runtime dependencies (native `fetch`).
