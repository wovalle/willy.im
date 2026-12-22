---
"@willyim/kit": minor
---

`/llms.txt` can be read in two steps: `?list` gives one line per method the caller may call (name, read-only mark, first sentence of its summary), and `?details=<method>,<service>` gives the full entry of only the methods and services named. A name the caller can't see answers like a missing one. The full file no longer prints a description that repeats the summary.
