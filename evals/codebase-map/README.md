# Codebase map

Checks the reported failure where a map named a few parts and left most files under "Everything else". Each case draws a folder of this repository with the server's own prompts and follow-up passes. `desktop` is big enough that a quick model stops early. `small` is the control: a package one or two passes can cover.

A map passes when parts at the innermost level own at least 95% of the source files and none of them is a catch-all. The grade cannot tell whether names and summaries make sense, so read a few in `results.json`.

```sh
cd evals
pnpm codebase-map --out runs/map-before
pnpm codebase-map --out runs/map-after --baseline runs/map-before/results.json
```

`--model` and `--effort` default to `gpt-6-luna` and `low`, the weakest choice a map gets without its own setting. `--case desktop,small` and `--samples 1` limit a run.

Uses the local Codex login. Each case runs three times. `desktop` makes about ten calls a sample, `small` one to three; `calls` in the results lists them. The CLI does not expose per-call cost.
