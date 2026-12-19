---
"@willyim/kit": minor
---

`@willyim/kit/assistant`: a chat assistant over the app's own tools on the AI SDK (`ai` >= 7, optional peer). `assistantHandler(app, { caller, model })` serves one chat turn as a UI message stream plus the caller's thread history; tools not hinted `readOnly` pause for the person's approval and run server-side on the request that carries it. `aiTools()` gives the same tools to any AI SDK runtime. Threads live in a `ThreadStore` the app provides.
