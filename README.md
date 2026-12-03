<p align="center"><img src="docs/assets/vectora-logo.svg" alt="Vectora" width="320"></p>

# Vectora OS

Self-hosted, open-source workspace for developers and coding agents (Claude Code, Codex): issues, documents, ADRs and indexed project knowledge in one place, available to agents over MCP with citations and pinned revisions. Agents work in their own environment and report evidence; humans accept the result.

> Status: pre-alpha skeleton. Part of the [vectora-os](https://github.com/vectora-os) organization.

What Vectora is, its editions (Kit, Core, Cloud, Enterprise) and where the line between them is — [PRODUCT.md](PRODUCT.md); phases — [ROADMAP.md](ROADMAP.md).

## Run

```bash
cd deploy
cp .env.example .env    # optional: port, allowed hosts, database password, upgrade settings
docker compose up -d --build
```

Open http://localhost:8080 for the web app; `curl http://localhost:8080/api/health` returns `{"status":"ok"}`. MCP clients connect to http://localhost:8080/mcp.

Two containers: `vectora` (API + MCP + worker + web) and `postgres` (PostgreSQL 19 + pgvector). All settings live in `deploy/.env`; [`deploy/.env.example`](deploy/.env.example) lists them with their defaults. The instance listens on 127.0.0.1 only: put a reverse proxy with TLS in front of it to reach it from other machines.

## Develop

Requirements: Node.js 26, pnpm 12.25+, Docker.

```bash
pnpm install
pnpm verify          # lint, test, typecheck, build
pnpm start:server    # http://localhost:8080/api
pnpm start:web       # http://localhost:4200
```

Repository layout, commands and rules for contributors and agents — [AGENTS.md](AGENTS.md).

## Contributing

Contributions are accepted under the [Contributor License Agreement](CLA.md): on your first pull request a bot asks you to sign it with a comment. It lets the project offer Vectora OS under commercial terms as well ([PRODUCT.md](PRODUCT.md)).

## License

Vectora OS is open source under two licenses:

| Part                                                                             | License                                  | Why                                                                                                                             |
| -------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Server, web app, CLI and internal packages (`apps/*`, `packages/*` except below) | [AGPL-3.0-only](LICENSE)                 | Whoever runs a modified Vectora OS as a network service offers its source to the users of that service.                         |
| `packages/contracts` — REST and MCP schemas                                      | [Apache-2.0](packages/contracts/LICENSE) | Integrations, SDKs and agent tooling can use the contracts in code under any license. SDKs and examples will be Apache-2.0 too. |

Contributions come in under the [CLA](CLA.md), which also lets the project offer commercial terms.

Each package declares its license in the `license` field of its `package.json`, and every source file starts with a matching `// SPDX-License-Identifier:` line; lint fails without it and `pnpm nx lint <project> --fix` adds it. Dependencies are checked against the same split — [docs/licenses.md](docs/licenses.md).


TEST BY ANOTHER ACCOUNT
