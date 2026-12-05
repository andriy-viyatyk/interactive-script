---
paths:
  - "doc/tasks/**"
  - "doc/epics/**"
---

When creating or editing task documents:

- Follow the structure: Goal → Background → Implementation Plan → Concerns → Acceptance Criteria → Files Changed
- The implementation plan has exact file paths and enough detail to implement after context compaction
- Cite the review report entry (E1, B3, R2, …) the task addresses, and name the repro script that proves the fix
- Resolve all "TBD" and "open question" items before implementation begins
- Include before → after code snippets for changes
- A protocol change lists every side it touches: host, webview, JS, Python and PowerShell libraries, docs, demo
- List files that need NO changes
- Remove conversational artifacts that confuse a fresh reader
- Link tasks to their epic when applicable
