# Client parity

T3 Code has one client, `apps/web`. The desktop app (`apps/desktop`) wraps it and extends it through Electron IPC, and a phone uses it in the browser. This page is what authors and reviewers (AGENTS.md, the `Surface Parity` check, CodeRabbit) hold changes to.

## Where a change must work

A feature ships in the browser and in the desktop app in the same PR, and works at phone widths. Only Electron windows, pop-outs, and desktop install and update flows may exist on desktop alone.

## Shared logic

Non-rendering logic (derivation, sorting, filtering, parsing, formatting, gating, drafts, model selection, PR and git status) lives in `packages/client-runtime`, which has no React. `apps/web` keeps rendering, layout, hooks and platform adapters. When `client-runtime` already has something, use it instead of writing another copy.

## Agent reach

A capability a user triggers is a service method that an MCP tool (`apps/server/src/mcp/toolkits`) and scheduled tasks can reach, not logic only the WebSocket handler calls. A new field on a user command also reaches the matching MCP tool's input. Client-only preferences and playback need no tool; anything that triggers a command or changes shared state does.
