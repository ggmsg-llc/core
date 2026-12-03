// SPDX-License-Identifier: AGPL-3.0-only
import {
  All,
  Controller,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node';
import type { ServerResponse } from 'node:http';
import { McpAccessGuard, type McpRequest } from './mcp-access.guard.js';
import { McpServerFactory } from './mcp-server.factory.js';

/** Streamable HTTP MCP endpoint (spec §7, VX-ADR-8), stateless: one server and transport per request. */
@Controller('mcp')
@UseGuards(McpAccessGuard)
export class McpController {
  constructor(
    @Inject(McpServerFactory) private readonly servers: McpServerFactory,
  ) {}

  @Post()
  async post(
    @Req() req: McpRequest,
    @Res() res: ServerResponse,
  ): Promise<void> {
    const principal = req.vectoraPrincipal;
    if (!principal) throw new Error('McpAccessGuard did not run');

    const server = this.servers.create(principal);
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  }

  /** Stateless server: no standalone SSE stream (GET) and no sessions to delete (DELETE). */
  @All()
  other(@Res() res: ServerResponse): void {
    res.writeHead(HttpStatus.METHOD_NOT_ALLOWED, {
      Allow: 'POST',
      'Content-Type': 'application/json',
    });
    res.end(
      JSON.stringify({
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed.' },
        id: null,
      }),
    );
  }
}
