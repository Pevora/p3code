# Codebase map

Checks the reported failure where a map named a few parts and left most files under "Everything else". Each case draws a folder of this repository with the server's own prompts and follow-up passes. `desktop` is big enough that a quick model stops early. `small` is the control: a package one or two passes can cover.

A map passes when parts at the innermost level own at least 95% of the source files and none of them is a catch-all.

Each sample then has its parts explained. At least 95% of them must come back with an explanation, 70% of the explanations must quote code, and 90% of the quotes must be found in the file they name.

The grade cannot tell whether names, summaries and explanations are true, so read a few in `results.json`.

```sh
cd evals
pnpm codebase-map --out runs/map-before
pnpm codebase-map --out runs/map-after --baseline runs/map-before/results.json
```

`--model` and `--effort` default to `gpt-6-luna` and `low`, the weakest choice a map gets without its own setting. `--case desktop,small` and `--samples 1` limit a run.

Uses the local Codex login. Each case runs three times. `calls` in the results lists the calls of each sample. Explaining takes one call for every six parts, so `desktop` makes a few dozen and takes six to seven minutes a sample. The CLI does not expose per-call cost.
