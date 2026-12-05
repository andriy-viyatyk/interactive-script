# Interactive Script — Agent Guidelines (Codex)

Read and follow [`doc/agents-common.md`](doc/agents-common.md) completely. It is the canonical source of project
context, task workflow, verification and coding standards for all coding agents in this repository.

Do **not** read the root `CLAUDE.md`; it holds only Claude-Code-specific rules layered on the same shared document.

## Codex compatibility

- References to "the agent" in `doc/agents-common.md` apply to Codex.
- Every commit created by Codex MUST include this exact trailer: `Co-authored-by: Codex <noreply@openai.com>`.
- Codex-specific instructions in this file take precedence over conflicting instructions elsewhere.
