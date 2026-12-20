---
"@willyim/kit": minor
---

`@willyim/kit/assistant/drizzle`: `assistantTables()` declares the assistant's threads and messages tables for an app's drizzle schema (SQLite / D1), and `drizzleThreadStore(db, tables, { owner, scope? })` is a `ThreadStore` over them, scoped to one owner. Apps no longer write their own store.
