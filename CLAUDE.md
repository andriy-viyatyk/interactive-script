# Interactive Script — Claude Code Instructions

The project context — task workflow, dashboard rules, verification, coding standards — is shared by all coding agents
and lives in [doc/agents-common.md](doc/agents-common.md). It is imported below and applies in full. This file adds
only rules specific to Claude Code. (Codex reads `AGENTS.md` instead and must ignore this file.)

@doc/agents-common.md

## Claude-specific rules

- Bugs the user reports and visual defects: investigate and fix them yourself.
- Large investigations or mechanical implementations may be delegated (subagents, or Codex through the `codex-dev`
  skill when the user asks). The delegated agent gets the task document path and must read `doc/agents-common.md`
  first; it does not commit.
- When several agents use the VS Code test instance at once, give each its own `DEV_INSTANCE` name and ports.
