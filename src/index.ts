#!/usr/bin/env node

/**
 * ACE Flash Memory MCP Server
 * Model Context Protocol server for managing insights with feedback
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { log } from './logger.js';
import {
  addInsight,
  listIndex,
  getDetail,
  markHelpful,
  markHarmful,
  searchInsights,
  deleteInsight,
  exportMemory,
} from './tools.js';

const server = new Server(
  {
    name: 'mcp-learning-memory',
    version: '0.2.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'add_insight',
        description: 'Add a new insight to memory',
        inputSchema: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'Title of the insight (max 200 chars)',
            },
            tags: {
              type: 'array',
              items: { type: 'string' },
              description: 'Tags for categorization (max 10 tags, 50 chars each)',
            },
            content: {
              type: 'string',
              description: 'Content of the insight (max 10000 chars)',
            },
            overwrite: {
              type: 'boolean',
              description: 'If true, overwrite existing insight with same title (default: false)',
            },
            sourceUrl: {
              type: 'string',
              description: 'Optional source URL for the insight (max 2000 chars)',
            },
          },
          required: ['title', 'tags', 'content'],
        },
      },
      {
        name: 'list_index',
        description: 'List all insights (index view without full content) with optional filtering and sorting',
        inputSchema: {
          type: 'object',
          properties: {
            tags: {
              type: 'array',
              items: { type: 'string' },
              description: 'Filter by tags (AND logic - insight must have all specified tags)',
            },
            minHelpful: {
              type: 'number',
              description: 'Minimum helpful count (default: 0)',
            },
            sortBy: {
              type: 'string',
              enum: ['created', 'lastUsed', 'helpful'],
              description: 'Sort field (default: lastUsed)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 50)',
            },
          },
        },
      },
      {
        name: 'get_detail',
        description: 'Get full details of a specific insight',
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'ID of the insight to retrieve',
            },
          },
          required: ['id'],
        },
      },
      {
        name: 'mark_helpful',
        description: 'Mark an insight as helpful',
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'ID of the insight to mark as helpful',
            },
          },
          required: ['id'],
        },
      },
      {
        name: 'mark_harmful',
        description: 'Mark an insight as harmful',
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'ID of the insight to mark as harmful',
            },
          },
          required: ['id'],
        },
      },
      {
        name: 'search_insights',
        description: 'Search insights by query string with contextual ranking',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query string (searches in title, content, and tags)',
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results (default: 5)',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'delete_insight',
        description: 'Delete an insight by ID',
        inputSchema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
              description: 'ID of the insight to delete',
            },
          },
          required: ['id'],
        },
      },
      {
        name: 'export_memory',
        description: 'Export all insights in JSON or Markdown format',
        inputSchema: {
          type: 'object',
          properties: {
            format: {
              type: 'string',
              enum: ['json', 'markdown'],
              description: 'Export format: json (default) or markdown',
            },
          },
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'add_insight': {
        const { title, tags, content, overwrite, sourceUrl } = args as {
          title: string;
          tags: string[];
          content: string;
          overwrite?: boolean;
          sourceUrl?: string;
        };
        const addResult = await addInsight(title, tags, content, overwrite ?? false, sourceUrl);

        // Return human-readable format
        if (addResult.success) {
          const data = addResult.data as { id: string; overwritten: boolean };
          return {
            content: [{
              type: 'text',
              text: `${addResult.message}\n\nID: ${data.id}\nOverwritten: ${data.overwritten ? 'Yes' : 'No'}`,
            }],
          };
        } else {
          // Handle error case (including duplicate detection)
          let errorText = addResult.message;
          if (addResult.data) {
            const dupData = addResult.data as { duplicate?: boolean; existingId?: string; existingTitle?: string };
            if (dupData.duplicate) {
              errorText += `\n\nExisting insight:\nID: ${dupData.existingId}\nTitle: "${dupData.existingTitle}"`;
            }
          }
          return {
            content: [{ type: 'text', text: errorText }],
            isError: true,
          };
        }
      }

      case 'list_index': {
        const { tags, minHelpful, sortBy, limit } = args as {
          tags?: string[];
          minHelpful?: number;
          sortBy?: 'created' | 'lastUsed' | 'helpful';
          limit?: number;
        };
        const listResult = await listIndex({ tags, minHelpful, sortBy, limit });
        // Return human-readable text format instead of JSON
        if (listResult.success && Array.isArray(listResult.data)) {
          const entries = listResult.data as Array<{
            id: string;
            title: string;
            tags: string[];
            helpful: number;
            harmful: number;
            contentPreview?: string;
            contentTruncated?: boolean;
            sourceUrl?: string;
            trustScore: number;
            warning?: string;
          }>;
          if (entries.length === 0) {
            return {
              content: [{ type: 'text', text: 'No insights found.' }],
            };
          }
          const lines = [`${listResult.message}\n`];
          for (const entry of entries) {
            lines.push(`[${entry.id}] ${entry.title}`);
            let statsLine = `Tags: ${entry.tags.join(', ') || 'none'} | Stats: Helpful ${entry.helpful} / Harmful ${entry.harmful} (Trust: ${entry.trustScore})`;
            if (entry.warning) {
              statsLine += ` ⚠️ ${entry.warning}`;
            }
            lines.push(statsLine);
            if (entry.sourceUrl) {
              lines.push(`Source: ${entry.sourceUrl}`);
            }
            if (entry.contentPreview) {
              const preview = entry.contentTruncated
                ? entry.contentPreview + '...'
                : entry.contentPreview;
              lines.push(`> ${preview}`);
            }
            lines.push('');
          }
          return {
            content: [{ type: 'text', text: lines.join('\n').trim() }],
          };
        } else {
          // Handle error case
          return {
            content: [{ type: 'text', text: listResult.message }],
            isError: true,
          };
        }
      }

      case 'get_detail': {
        const { id } = args as { id: string };
        const detailResult = await getDetail(id);

        // Return human-readable format
        if (detailResult.success) {
          const insight = detailResult.data as {
            id: string;
            title: string;
            tags: string[];
            content: string;
            helpful: number;
            harmful: number;
            created: string;
            lastUsed: string;
            sourceUrl?: string;
          };
          // Calculate trust score for display
          const trustScore = Number(((insight.helpful - insight.harmful * 2) / (insight.helpful + insight.harmful + 1)).toFixed(2));
          const lines = [
            insight.title,
            ``,
            `ID: ${insight.id}`,
            `Tags: ${insight.tags.join(', ')}`,
            `Stats: Helpful ${insight.helpful} / Harmful ${insight.harmful} (Trust: ${trustScore})`,
            `Created: ${insight.created}`,
            `Last Used: ${insight.lastUsed}`,
          ];
          if (insight.sourceUrl) {
            lines.push(`Source: ${insight.sourceUrl}`);
          }
          if (trustScore < 0) {
            lines.push(`⚠️ Warning: Low trust score`);
          }
          lines.push(``, `Content:`, insight.content);
          return {
            content: [{ type: 'text', text: lines.join('\n') }],
          };
        } else {
          return {
            content: [{ type: 'text', text: detailResult.message }],
            isError: true,
          };
        }
      }

      case 'mark_helpful': {
        const { id } = args as { id: string };
        const helpfulResult = await markHelpful(id);

        // Return human-readable format
        if (helpfulResult.success) {
          return {
            content: [{ type: 'text', text: helpfulResult.message }],
          };
        } else {
          return {
            content: [{ type: 'text', text: helpfulResult.message }],
            isError: true,
          };
        }
      }

      case 'mark_harmful': {
        const { id } = args as { id: string };
        const harmfulResult = await markHarmful(id);

        // Return human-readable format
        if (harmfulResult.success) {
          return {
            content: [{ type: 'text', text: harmfulResult.message }],
          };
        } else {
          return {
            content: [{ type: 'text', text: harmfulResult.message }],
            isError: true,
          };
        }
      }

      case 'search_insights': {
        const { query, limit } = args as {
          query: string;
          limit?: number;
        };
        const searchResult = await searchInsights(query, limit);
        // Return human-readable text format instead of JSON
        if (searchResult.success && Array.isArray(searchResult.data)) {
          const entries = searchResult.data as Array<{
            id: string;
            title: string;
            tags: string[];
            helpful: number;
            harmful: number;
            contentPreview?: string;
            contentTruncated?: boolean;
            sourceUrl?: string;
            trustScore: number;
            warning?: string;
          }>;
          if (entries.length === 0) {
            return {
              content: [{ type: 'text', text: searchResult.message }],
            };
          }
          const lines = [`${searchResult.message}\n`];
          for (const entry of entries) {
            lines.push(`[${entry.id}] ${entry.title}`);
            let statsLine = `Tags: ${entry.tags.join(', ') || 'none'} | Stats: Helpful ${entry.helpful} / Harmful ${entry.harmful} (Trust: ${entry.trustScore})`;
            if (entry.warning) {
              statsLine += ` ⚠️ ${entry.warning}`;
            }
            lines.push(statsLine);
            if (entry.sourceUrl) {
              lines.push(`Source: ${entry.sourceUrl}`);
            }
            if (entry.contentPreview) {
              const preview = entry.contentTruncated
                ? entry.contentPreview + '...'
                : entry.contentPreview;
              lines.push(`> ${preview}`);
            }
            lines.push('');
          }
          return {
            content: [{ type: 'text', text: lines.join('\n').trim() }],
          };
        } else {
          // Handle error case
          return {
            content: [{ type: 'text', text: searchResult.message }],
            isError: true,
          };
        }
      }

      case 'delete_insight': {
        const { id } = args as { id: string };
        const deleteResult = await deleteInsight(id);

        if (deleteResult.success) {
          return {
            content: [{ type: 'text', text: deleteResult.message }],
          };
        } else {
          return {
            content: [{ type: 'text', text: deleteResult.message }],
            isError: true,
          };
        }
      }

      case 'export_memory': {
        const { format } = args as { format?: 'json' | 'markdown' };
        const exportResult = await exportMemory(format ?? 'json');

        if (exportResult.success) {
          const resultData = exportResult.data as { data: string; count: number };
          return {
            content: [{
              type: 'text',
              text: `${exportResult.message}\n\n${resultData.data}`,
            }],
          };
        } else {
          return {
            content: [{ type: 'text', text: exportResult.message }],
            isError: true,
          };
        }
      }

      default:
        return {
          content: [
            {
              type: 'text',
              text: `Unknown tool: ${name}`,
            },
          ],
          isError: true,
        };
    }
  } catch (error) {
    log.error('Tool execution error:', error);
    return {
      content: [
        {
          type: 'text',
          text: `Error executing tool: ${(error as Error).message}`,
        },
      ],
      isError: true,
    };
  }
});

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log.info('MCP Learning Memory server running');
}

main().catch((error) => {
  log.error('Server error:', error);
  process.exit(1);
});
