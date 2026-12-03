// SPDX-License-Identifier: AGPL-3.0-only
import { Module } from '@nestjs/common';
import { McpAccessGuard } from './mcp-access.guard.js';
import { MCP_CONFIG, type McpConfig, mcpConfigFromEnv } from './mcp.config.js';
import { McpController } from './mcp.controller.js';
import { McpServerFactory } from './mcp-server.factory.js';
import { FixtureProjectsReader, PROJECTS_READER } from './projects.reader.js';
import {
  API_TOKEN_STORE,
  type ApiTokenStore,
  FileApiTokenStore,
} from './tokens/api-token.store.js';
import { ApiTokenService } from './tokens/api-token.service.js';

@Module({
  controllers: [McpController],
  providers: [
    { provide: MCP_CONFIG, useFactory: () => mcpConfigFromEnv() },
    {
      provide: API_TOKEN_STORE,
      inject: [MCP_CONFIG],
      useFactory: (config: McpConfig) =>
        new FileApiTokenStore(config.tokensFile),
    },
    {
      provide: ApiTokenService,
      inject: [API_TOKEN_STORE],
      useFactory: (store: ApiTokenStore) => new ApiTokenService(store),
    },
    { provide: PROJECTS_READER, useClass: FixtureProjectsReader },
    McpServerFactory,
    McpAccessGuard,
  ],
})
export class McpModule {}
