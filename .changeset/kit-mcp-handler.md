---
"@willyim/kit": minor
---

`mcpHandler(app, { context, oauth? })` in `@willyim/kit/mcp` serves an app's tools over stateless Streamable HTTP on any `Request -> Response` runtime. With `oauth` (a `createResourceServer`), it serves the RFC 9728 metadata, answers 401 with the OAuth challenge and verifies bearer JWTs, so MCP clients that sign in through the IdP work without app code. Other bearers (API keys) reach `context` as they are. The `@modelcontextprotocol/sdk` peer is now `^1.25.0`.
