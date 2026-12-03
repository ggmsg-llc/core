---
type: lesson
title: Pinning outbound HTTP to the checked address in Node
status: draft
date: 2026-12-03
owner: context-engineer
tags: [security, ssrf]
review_by: 2027-06-03
---

# Pinning outbound HTTP to the checked address in Node

## What happened

The embeddings adapter (VX-5) resolved the host, checked every address against the SSRF policy, then called `fetch`, which resolved the name again. A DNS answer that changes between the two lookups (DNS rebinding) would send the request to loopback or cloud metadata. VX-65 closed it before URL ingest, where URLs come from users.

## Lesson

- Check the addresses where the socket gets them: the `lookup` option of `http.request` / `net.connect`. It is called for every new connection with `{ all: true }` (happy eyeballs) and must return exactly the checked list. One resolution then serves both the check and the connection.
- `net.connect` never calls `lookup` for a literal IP host: check literal IPs before the request. Do not hand out a bare `lookup` hook as an API; expose only a request function that does both.
- On Node 26, `NODE_USE_ENV_PROXY=1` routes `fetch` and `http.globalAgent` through `HTTP(S)_PROXY`, and the proxy resolves the name itself. A request with `agent: false` does not use the proxy. Socket reuse between callers with different policies is also unsafe, which is another reason for `agent: false` (or one agent per policy).
- `http.request(url)` turns `user:password@` in the URL into a Basic `Authorization` header: refuse credentials in outbound URLs.
- Env-dependent guarantees (proxy, `NODE_EXTRA_CA_CERTS`) are read at process start: test them in a child process, and generate TLS fixtures per run instead of committing a private key.

## Applies when

Any server-side request to a URL that a user or an admin can set: embeddings providers, URL ingest, webhooks, integrations. Use `pinnedRequest` from `packages/knowledge/src/lib/net` with the caller's `AddressCheck`.

## Sources

- VX-ADR-30: https://app.notion.com/p/42b0271f008881f0af4bc27770d3e0c1
- PR #24 (VX-65), its code review and security review
- `packages/knowledge/src/lib/net/pinned.ts`, `pinned.spec.ts`, `pinned.process.spec.ts`
