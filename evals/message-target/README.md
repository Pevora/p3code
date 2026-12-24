# Message target

Checks whether a message sent from the codebase map reaches the thread it is meant for. Follow-ups must go to their thread. The controls are complete requests, some about a part that a thread already works on, and must start new work.

```sh
cd evals
pnpm message-target --out runs/target-before
pnpm message-target --out runs/target-after --baseline runs/target-before/results.json
```

`--model` and `--effort` default to `gpt-6-luna` and `low`. `--case correction,same-part` and `--samples 1` limit a run. Add a case to `cases.ts`.

Uses the local Codex login. Each case runs three times, one short call per sample. The CLI does not expose per-call cost. `latencyMs` matters too, because the user waits for the answer before their message leaves.
