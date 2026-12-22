<!--
Read CONTRIBUTING.md before opening a PR. Review capacity is limited, and meeting
the requirements does not guarantee review or merging. Solve one underlying problem.
The same requirements apply to drafts. Draft status does not defer triage or closure.
Use a conventional commit title in plain language, such as "fix(web): new threads no longer spike CPU".
-->

## Problem

<!-- Explain the problem in a sentence or two. Include expected behavior and
reproduction steps or environment where relevant. -->

## Change

<!-- Explain how this fixes the problem. If it spans components or clients,
explain why those changes are needed for the same fix. Split independent fixes. -->

## Surfaces

<!-- Say where the change works (docs/internals/18_client-parity.md) and name anything left out and why.
The client-runtime and agents lines may say why none was needed ("rendering only", "no new capability").
A follow-up, "deferred", "separate PR" or "N/A" is not a reason.
Delete this section only when the PR touches no UI, contract or user-triggered capability. -->

- Desktop app, local and remote environments:
- Shared logic in `client-runtime`:
- Agents (MCP tool):

## Scope

<!-- We accept bug fixes, not features. Link the issue that shows the bug. For a
small fix of an obvious bug, say why it needs no issue. If a maintainer asked for
this PR, link the request. -->

## Verification

<!-- Describe the checks you ran and the observed results for the changed behavior,
such as repro output or before/after captures. State anything you could not check.

For UI changes, include clear before/after screenshots. Include a short recording
when motion, timing, transitions, or interaction details are needed to demonstrate
the change. Upload evidence to GitHub and embed or link it here. Never commit PR-only assets. -->

<!-- If you used an agent, end with the model and harness that did the work. -->
