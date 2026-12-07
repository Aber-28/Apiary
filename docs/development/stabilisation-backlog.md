# Current release stabilisation backlog

Owner feedback, 2026-12-07. All implementation on Gpt-branch. Status: open, not yet fixed or tested.

| ID | Priority | Acceptance criteria |
|---|---|---|
| API-001 | High | Keep installation buttons for missing providers; hide uninstalled provider panels; show installed providers only, with connection status and sign-in action if needed. No redundant installation or terminal instructions. Preserve API-key route. Both installed means both visible. |
| API-002 | High | After verified successful sign-in, replace check-again action with OK/Close; clear stale testing/syncing text. Failed tests retain retry. |
| API-003 | High | Team naming and workforce choices precede CEO creation; preserve choices across navigation. |
| API-004 | High | Connected AI generates naming categories and deeper relevant choices, 20 options per naming round, multi-select and custom input. CEO and agents use selected themes. |
| API-005 | High | Choose CEO-only or starter specialists; generate theme-appropriate names and baseline descriptions, responsibilities, skills, focus, guardrails and applicable limits. Generated permissions cannot exceed owner policy. Review before creation. |
| API-006 | High | Connected AI drives intelligent interview after names are chosen; no arbitrary minimum or maximum question count; stop when sufficient context exists, allow user to finish. |
| API-007 | Medium | Newly created vault displays successful creation confirmation; existing vault has distinct message. Never claim success on failure. |
| API-008 | Low | New task Add button becomes Submit; preserve existing behavior. |
| API-009 | Medium | Agent reports automatically include relevant technical details, changes, commands, tests and unresolved issues; redact secrets; avoid asking whether details are wanted. |
| API-010 | Critical | Skipping account creation during installation and browser onboarding must not require account login. Existing accounts must remain protected. Distinguish account login from LAN access token; unauthenticated LAN exposure requires explicit owner decision and security review. |

## Proposed order

Audit authentication first; then provider UI and modal state, vault and task labels, reporting, and finally adaptive onboarding/workforce flow. Add regression tests and validate on owner's test machine. No production changes or merge to main without approval.
