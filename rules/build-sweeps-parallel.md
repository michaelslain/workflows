# Build Sweeps Parallel

_When AUTHORING a tool that sweeps many items, build it parallel and resource-aware from the start; size the pool from real CPU and memory, never a hardcoded constant_

About writing a sweep (scratch harnesses included), not a check to add before every run. A sweep of three items needs no pool, and a working sequential tool you are not touching stays as it is.

- **One browser or process, many workers:** open N tabs or targets against one launcher.
- **Default pool = min(CPU budget, memory budget).** CPU budget is cores free now (`os.cpus().length - os.loadavg()[0]`), since other sessions share the machine; memory from `os.freemem()`. Weigh each worker's cost: a tab 50–100 MB, a worker with its own model about two cores. Keep a `--concurrency` override.
- **Converge on a settled state** rather than a fixed sleep per item.
- **A timeout per item**, not one around the sweep, so one hung item is skipped.
- **Print each result as it lands**, never only at the end.
- Sibling tools in one directory share the pool helper.

**The tell:** a long job while CPU and memory sit idle is serialized waiting.

Examples and history: `~/.claude/rule-notes/build-sweeps-parallel.md`
