# Global search

The wide box at the top of every page searches everything at once. Press **Ctrl+K** (**⌘K** on a Mac) from anywhere to jump to it. On a phone, tap the magnifier.

| Group | What is matched |
| --- | --- |
| Projects | Name and goal |
| Team | Names, titles and roles |
| Tasks | Title, notes and labels |
| Devices | Name, type, address and notes |
| Project templates | Name, description and goal |
| Past chats | The text of your messages and the agents' replies |
| Secret names | Names and notes only |

Every word you type must match, in any order. Press Enter to open the first result, or click any result. **Secret values are never searched or shown.** Secret names are only searched while the vault is unlocked; when it is locked, the results say so.

## API

`GET /api/search?q=...` returns `{ q, groups: [{ type, label, total, items: [{ title, sub, href }] }], note }`.
