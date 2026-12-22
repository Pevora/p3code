# Client parity

P3 Code ships one client: the desktop app (`apps/desktop`), an Electron shell around the UI in `apps/web`. Shipped servers serve no UI. Only a dev server serves `apps/web` to a browser, so that contributors and agents can test it without packaging the app. This page is what authors and reviewers (AGENTS.md, the `Surface Parity` check, CodeRabbit) hold changes to.

## Where a change must work

A change must work in the desktop app, against its own bundled server and against a remote environment. Keep `apps/web` running in a dev browser: anything that needs the desktop bridge degrades there instead of failing. Do not add features or polish for browser users. Layouts must hold in narrow windows and pop-outs.

## Shared logic

Non-rendering logic (derivation, sorting, filtering, parsing, formatting, gating, drafts, model selection, PR and git status) lives in `packages/client-runtime`, which has no React. `apps/web` keeps rendering, layout, hooks and platform adapters. When `client-runtime` already has something, use it instead of writing another copy.

## Agent reach

A capability a user triggers is a service method that an MCP tool (`apps/server/src/mcp/toolkits`) and scheduled tasks can reach, not logic only the WebSocket handler calls. A new field on a user command also reaches the matching MCP tool's input. Client-only preferences and playback need no tool; anything that triggers a command or changes shared state does.
