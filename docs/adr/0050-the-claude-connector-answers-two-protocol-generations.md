# The Claude connector answers two protocol generations

Status: accepted (2027-01-02).

The connector moved from `@modelcontextprotocol/sdk` (version 1) to `@modelcontextprotocol/server` (version 2). `functions/src/mcp/mcpHttp.ts` holds all of the HTTP handling.

- Clients that open with `initialize` (the 2024 and 2025 revisions) and clients that send everything with each request (the `2026-07-28` revision) reach the same tools through the same `buildMcpServer`.
- The library's own fallback for older clients answers with an event stream. Ours answers with one JSON body, as it did on version 1, so the two paths are routed by `isLegacyRequest`.
- We turn the request and response into web objects ourselves. `@modelcontextprotocol/node` does the same but depends on `hono` 4, which would bring that package back.
- The server says its lists never change and refuses `subscriptions/listen` (`maxSubscriptions: 0`). Nothing here ever sends a change notice, and an open subscription would hold a paid function instance until it times out.

## Consequences

- Register tools with `z.object({ ... })`, not a bare shape.
- Change a library answer with `server.server.use(method, middleware)`. Don't reach into private fields.
- Calling a tool that doesn't exist is now a protocol error (`-32602`), not a tool result with `isError`.
- The root package still has `hono` 4, because `firebase-tools` uses version 1 of the library.
