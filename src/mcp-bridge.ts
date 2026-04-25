#!/usr/bin/env node
/**
 * NanoClaw MCP Bridge
 *
 * Exposes NanoClaw's task status over MCP so any MCP-compatible client
 * (Claude Code, Claude Desktop, third-party MCP hosts) can poll for
 * results without filesystem access.
 *
 * Tools:
 *   get_result   — reads ~/nanoclaw/status.json and returns it
 *   watch_task   — polls until status is no longer 'running', then returns
 *
 * Usage (stdio transport):
 *   node dist/mcp-bridge.js
 *
 * Wire into your MCP host's config (e.g. Claude Code's mcp.json) as a
 * local stdio server:
 *   "nanoclaw-bridge": { "command": "node", "args": ["/path/to/dist/mcp-bridge.js"] }
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { readStatus } from './status.js';

const server = new Server(
  { name: 'nanoclaw-bridge', version: '1.0.0' },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'get_result',
      description:
        "Read NanoClaw's latest task status from ~/nanoclaw/status.json. " +
        'Returns: last_task (task id), status (idle|running|complete|error), ' +
        'output (task result text), timestamp, errors.',
      inputSchema: {
        type: 'object' as const,
        properties: {},
      },
    },
    {
      name: 'watch_task',
      description:
        "Poll ~/nanoclaw/status.json every 3 seconds until status is no longer 'running', " +
        'then return the final result. Use this after dispatching a task to Kai and waiting ' +
        'for completion. Maximum wait time is controlled by timeout_seconds (default 300).',
      inputSchema: {
        type: 'object' as const,
        properties: {
          timeout_seconds: {
            type: 'number',
            description:
              'Maximum seconds to wait before returning with current status. Default: 300.',
          },
        },
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  if (name === 'get_result') {
    const status = readStatus();
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(status, null, 2),
        },
      ],
    };
  }

  if (name === 'watch_task') {
    const timeoutSeconds = (args?.timeout_seconds as number) ?? 300;
    const deadline = Date.now() + timeoutSeconds * 1000;
    const POLL_INTERVAL_MS = 3000;

    while (Date.now() < deadline) {
      const status = readStatus();
      if (status.status !== 'running') {
        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(status, null, 2),
            },
          ],
        };
      }
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    // Timeout reached — return whatever we have
    const finalStatus = readStatus();
    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              ...finalStatus,
              _watch_note: `Timed out after ${timeoutSeconds}s — status is still 'running'`,
            },
            null,
            2,
          ),
        },
      ],
    };
  }

  return {
    content: [{ type: 'text' as const, text: `Unknown tool: ${name}` }],
    isError: true,
  };
});

const transport = new StdioServerTransport();
await server.connect(transport);
