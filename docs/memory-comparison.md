# Session startup comparison (2026-12-29)

An isolated Codex CLI installation had zero MCP servers initially, one after
registering Memoria alone, and both servers in a separate home with the
Contextual marketplace plugin. The comparison measures available context.
It does not measure model accuracy, model latency, or token billing.

| Setup | Active Memoria keys | Live local facts with receipts | Added characters | Median read time |
| --- | ---: | ---: | ---: | ---: |
| Neither layer | 0 | 0 | 0 | No read |
| Memoria | 6 | 0 | 2,172 | 2.074 s |
| Contextual + Memoria | 6 | 3 | 4,689 | 2.180 s |

The baseline counts only these two integrations. Native history, repository
files, agent instructions and tool schemas are outside the measurement.

To repeat with your own data:

1. Use an empty project directory called `contextual` and an isolated `CODEX_HOME`.
   Install the generated marketplace plugin as described in [the adapter guide](harness-adapters.md).
2. Send `PreToolUse` events and matching MCP calls for two decisions, a
   constraint and a task. Supersede the first decision with the second.
   Use distinct tool IDs and the same session ID throughout.
3. Alternate three fresh `memoria context --scope project:contextual` reads
   with three direct `SessionStart` calls to the installed `hooks/entry.js codex`.
   Count keys in the Markdown and `additionalContext` respectively. Check the
   live subjects, receipt IDs, absence of the retired subject and unchanged ledger.

The Memoria reads took 2,074 / 2,097 / 1,288 ms; the combined reads took
2,118 / 2,180 / 2,584 ms. The 106 ms difference between medians is smaller
than the variation across runs. The combined output included six record IDs
and additional metadata. The default Memoria summary uses compact keys;
`memoria context --json` also provides IDs and provenance. The local facts
were deliberately kept out of Notion. Each harness has its own local ledger.
