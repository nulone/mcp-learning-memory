/**
 * Logger that ONLY uses console.error
 * Never use console.error - it breaks MCP protocol
 */

export const log = {
  info: (...args: unknown[]) => console.error('[INFO]', ...args),
  error: (...args: unknown[]) => console.error('[ERROR]', ...args),
};
