# Architecture Guide

[← Back to CLAUDE.md](../CLAUDE.md) | [Testing Guide →](TESTING.md) | [Troubleshooting →](TROUBLESHOOTING.md) | [Contributing →](CONTRIBUTING.md)

## Project Architecture

mcp-learning-memory is a Model Context Protocol (MCP) server that provides persistent memory storage for AI assistants with learning capabilities. The architecture follows a modular design with clear separation of concerns.

### System Overview

```
┌─────────────────────────────────────────────────────────┐
│                    MCP Client (Claude)                   │
└───────────────────────────┬─────────────────────────────┘
                            │ JSON-RPC (stdio)
┌───────────────────────────▼─────────────────────────────┐
│                    src/index.ts                          │
│              (MCP Server + Request Router)               │
└───────────────────────────┬─────────────────────────────┘
                            │
┌───────────────────────────▼─────────────────────────────┐
│                    src/tools.ts                          │
│          (8 tools with Mutex protection)                 │
│  ┌──────────────────────────────────────────────────┐   │
│  │ addInsight | listIndex | searchInsights |        │   │
│  │ getDetail | markHelpful | markHarmful |          │   │
│  │ deleteInsight | exportMemory                     │   │
│  └──────────────────────────────────────────────────┘   │
└────┬────────────────────────────────────────────┬────────┘
     │                                            │
     ▼                                            ▼
┌─────────────────┐                    ┌──────────────────┐
│ src/validation.ts│                    │ src/storage.ts   │
│ - validateInput  │                    │ - loadMemory     │
│ - normalizeTags  │                    │ - saveMemory     │
│ - levenshtein    │                    │ - recovery logic │
│ - generateId     │                    │                  │
└─────────────────┘                    └──────────────────┘
                                                │
                                                ▼
                                    ┌──────────────────────┐
                                    │ ~/.local/share/      │
                                    │ ace-flash-memory/    │
                                    │ memory.json          │
                                    └──────────────────────┘
```

### Data Flow

1. **Client Request** → MCP JSON-RPC call via stdio
2. **Request Router** → Parses and routes to appropriate tool function
3. **Tool Function** → Acquires mutex lock, validates input
4. **Storage Layer** → Atomically reads/writes JSON file
5. **Response** → Returns success/failure with detailed message

---

## Core Modules

### 1. `src/types.ts`
**Purpose:** Type definitions and interfaces

**Interfaces:**
```typescript
export interface Insight {
  id: string;              // ace-NNNNNN format
  title: string;           // 1-200 chars (after trim)
  tags: string[];          // 1-10 tags, normalized
  content: string;         // max 10,000 chars (after trim)
  helpful: number;         // positive feedback count
  harmful: number;         // negative feedback count
  created: string;         // ISO timestamp
  lastUsed: string;        // ISO timestamp
}

export interface Memory {
  insights: Insight[];
}

export interface ToolResponse {
  success: boolean;
  message: string;
  data?: unknown;
}
```

**Design Decisions:**
- **Simple flat structure**: No nested objects for easy JSON serialization
- **String timestamps**: ISO format for readability and portability
- **Feedback counters**: Track helpfulness without storing individual votes
- **lastUsed tracking**: Enables sorting by recency

---

### 2. `src/logger.ts`
**Purpose:** Logging that respects MCP protocol

**Critical Constraint:** MCP uses stdio for JSON-RPC communication, so **stdout is reserved** for protocol messages. All logging MUST use stderr.

```typescript
export const log = {
  info: (...args: unknown[]) => console.error('[INFO]', ...args),
  error: (...args: unknown[]) => console.error('[ERROR]', ...args),
};
```

**Why console.error?**
- MCP protocol uses stdout exclusively for JSON-RPC
- Any stdout output corrupts the protocol stream
- console.error writes to stderr, which is safe for logging

**Usage:**
```typescript
// ✅ CORRECT
log.info('Loading memory from', path);
log.error('Failed to parse JSON', error);

// ❌ WRONG - Breaks MCP protocol!
console.log('Debug message');
```

---

### 3. `src/validation.ts`
**Purpose:** Input validation and normalization

**Key Functions:**

#### `validateInsightInput(title, tags, content)`
Validates user input AFTER trimming.

**Validation Order:**
1. Trim all inputs first
2. Check trimmed lengths against limits
3. Normalize and validate tags
4. Return error message or null

**Limits:**
```typescript
export const LIMITS = {
  TITLE_MAX: 200,
  TAGS_MAX: 10,
  TAG_LENGTH_MAX: 50,
  CONTENT_MAX: 10000,
} as const;
```

#### `normalizeTags(tags)`
Ensures tag consistency across all insights.

**Normalization Steps:**
1. Lowercase all tags
2. Trim whitespace
3. Filter out empty strings
4. Deduplicate (keep first occurrence)

**Example:**
```typescript
normalizeTags(['  React  ', 'REACT', 'Vue', '', 'vue'])
// → ['react', 'vue']
```

#### `generateId(nextNumber)`
Creates sequential IDs in ace-NNNNNN format.

**Example:**
```typescript
generateId(1)      // → 'ace-000001'
generateId(42)     // → 'ace-000042'
generateId(123456) // → 'ace-123456'
```

**Why Validation After Trim?**
- Users often paste text with trailing whitespace
- Trimming before validation provides better UX
- Stored data is always clean and consistent
- Error messages reflect actual stored values

---

### 4. `src/storage.ts`
**Purpose:** Atomic file I/O with corruption recovery

**Key Functions:**

#### `getMemoryPath()`
Returns XDG-compliant storage path.

**Platform Support:**
- Linux/macOS: `$XDG_DATA_HOME/ace-flash-memory/memory.json`
- Fallback: `~/.local/share/ace-flash-memory/memory.json`

#### `loadMemory()`
Loads memory with automatic corruption recovery.

**Recovery Flow:**
```typescript
try {
  const data = await fs.readFile(path, 'utf-8');
  const parsed = JSON.parse(data);

  if (!isValidMemory(parsed)) {
    // Invalid structure → backup and return empty
    return await createBackupAndReturnEmpty(path, 'invalid-structure');
  }

  return parsed;
} catch (error) {
  if (error instanceof SyntaxError) {
    // Corrupted JSON → backup and return empty
    return await createBackupAndReturnEmpty(path, 'corrupted-json');
  }
  throw error; // Unexpected error (e.g., permissions)
}
```

#### `saveMemory(memory)`
Atomic write using temp file + rename pattern.

**Atomic Write Pattern:**
```typescript
// 1. Write to temp file with unique name
const tmpPath = `${path}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 11)}`;
await fs.writeFile(tmpPath, JSON.stringify(memory, null, 2));

// 2. Atomic rename (replaces old file in single syscall)
await fs.rename(tmpPath, path);
```

**Why Atomic?**
- Process crash during write → temp file left behind, original intact
- Power loss during write → filesystem journaling ensures atomicity
- No partial writes or corrupted states

#### `isValidMemory(data)` & `isValidInsight(data)`
Structure validation to catch corruption early.

**Validates:**
- Correct object structure
- Required fields present
- Correct types for all fields
- Array types for tags

#### `createBackupAndReturnEmpty(path, reason)`
Handles corrupted files gracefully.

**Behavior:**
1. Rename corrupted file to `memory.json.corrupt.{timestamp}.{reason}`
2. Log warning with backup path
3. Return empty memory structure
4. Allow operations to continue normally

**Example Backup:**
```
memory.json.corrupt.2026-01-18T10-30-45-123Z.invalid-json
```

---

### 5. `src/tools.ts`
**Purpose:** 8 MCP tool implementations with concurrency safety

**Tools:**

1. **addInsight(title, tags, content, overwrite, sourceUrl)**
   - Creates new insight or updates existing by title
   - Validates input, normalizes tags
   - Generates sequential ID
   - Detects similar titles using Levenshtein distance
   - Optional sourceUrl for traceability

2. **listIndex(params)**
   - Returns insights with preview (first 100 chars)
   - Includes computed trustScore and warning for low trust
   - Supports filtering by tags (AND logic), minHelpful
   - Supports sorting by created, lastUsed, helpful
   - Supports limit parameter (default: 50)

3. **searchInsights(query, limit)**
   - Searches in title, content, and tags
   - Contextual ranking with trust score and decay factor
   - Returns top matches (default: 5)

4. **getDetail(id)**
   - Returns full insight content
   - Updates lastUsed timestamp
   - Returns error if not found

5. **markHelpful(id)**
   - Increments helpful counter
   - Updates lastUsed timestamp

6. **markHarmful(id)**
   - Increments harmful counter
   - Updates lastUsed timestamp

7. **deleteInsight(id)**
   - Permanently removes insight
   - Returns error if not found

8. **exportMemory(format)**
   - Exports all insights as JSON or Markdown
   - Markdown includes trust scores and statistics

**Mutex Pattern:**

All tools that modify memory use mutex to prevent race conditions:

```typescript
import { Mutex } from 'async-mutex';
const memoryMutex = new Mutex();

export async function addInsight(...) {
  await memoryMutex.runExclusive(async () => {
    const memory = await loadMemory();
    // modify memory
    await saveMemory(memory);
  });
}
```

**Why Mutex?**
- Prevents concurrent modifications from corrupting data
- Ensures load → modify → save happens atomically
- Serializes all write operations
- No locks needed in storage layer

**Overwrite Behavior:**

```typescript
const existing = memory.insights.find(i => i.title === trimmedTitle);

if (existing && !overwrite) {
  throw new Error('Duplicate title. Use overwrite=true to update.');
}

if (existing && overwrite) {
  // Update all fields except id and created
  existing.title = trimmedTitle;
  existing.tags = normalizedTags;
  existing.content = trimmedContent;
  existing.lastUsed = new Date().toISOString();
  // id and created remain unchanged
}
```

---

### 6. `src/index.ts`
**Purpose:** MCP Server implementation and request routing

**Server Setup:**

```typescript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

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
```

**Request Handlers:**

1. **ListToolsRequestSchema** — Returns available tools
2. **CallToolRequestSchema** — Routes to tool functions

**Tool Registration:**

```typescript
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'add_insight',
        description: 'Store a new insight or update existing one',
        inputSchema: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'Title (max 200 chars)' },
            tags: { type: 'array', items: { type: 'string' } },
            content: { type: 'string', description: 'Content (max 10000 chars)' },
            overwrite: { type: 'boolean', default: false },
          },
          required: ['title', 'tags', 'content'],
        },
      },
      // ... other tools
    ],
  };
});
```

**Request Routing:**

```typescript
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case 'add_insight': {
      const { title, tags, content, overwrite } = args as AddInsightArgs;
      const result = await addInsight(title, tags, content, overwrite);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
    // ... other cases
  }
});
```

**Error Handling:**

All tool functions return `ToolResponse` with success flag:

```typescript
try {
  // tool logic
  return { success: true, message: 'Insight added', data: insight };
} catch (error) {
  return { success: false, message: error.message };
}
```

This ensures clients always get structured responses, even for errors.

---

## Performance Characteristics

### Scalability

**Current Design:**
- Full file read/write on every operation
- O(n) search for duplicate titles
- O(n log n) sorting for listIndex

**Acceptable For:**
- < 1000 insights (sub-100ms operations)
- Single user workload
- Infrequent writes (< 10/minute)

**Not Suitable For:**
- Large datasets (> 10,000 insights)
- High-frequency writes
- Concurrent multi-user access

**Future Optimizations:**
- SQLite for indexed search
- Incremental writes for large datasets
- Read caching for frequent queries

### Memory Usage

- **Memory.json in RAM** — Full file loaded per operation
- **Mutex queue** — Queued operations held in memory
- **Typical footprint** — ~10MB for 1000 insights

### I/O Performance

- **Atomic rename** — O(1) filesystem operation
- **JSON parse/stringify** — O(n) with file size
- **File system cache** — OS-level caching helps repeated reads

---

## Security Model

### Threat Model

**In Scope:**
- Data corruption (handled via validation + backups)
- Invalid input (handled via validation)
- Concurrent access (handled via mutex)

**Out of Scope:**
- Multi-user isolation (single-user design)
- Network attacks (local-only)
- Code injection (no eval/exec)

### Security Guarantees

1. **No code execution** — Pure data storage, no eval()
2. **No network access** — Local file system only
3. **Input validation** — All inputs sanitized and validated
4. **No SQL injection** — JSON-based storage
5. **No XSS risk** — Server-side only, no HTML rendering

### Data Integrity

- **Atomic writes** — No partial updates
- **Validation on load** — Corrupt data triggers recovery
- **Automatic backups** — Corrupted files preserved
- **Schema enforcement** — Type checking at runtime

---

## Design Decisions

### Why JSON over SQLite?

**Pros:**
- Zero dependencies (node:fs only)
- Human-readable for debugging
- Easy backup/restore (just copy file)
- Atomic writes via rename

**Cons:**
- Full file read/write (slow for large datasets)
- No indexing (linear search)
- No query language

**Conclusion:** JSON is sufficient for < 1000 insights. SQLite would be better for larger scale.

### Why Mutex over Database Locks?

**Pros:**
- Simple implementation
- Works with JSON files
- No lock files to clean up
- Clear ownership semantics

**Cons:**
- In-process only (no multi-process protection)
- Serializes all operations

**Conclusion:** Mutex is appropriate for single-process MCP server.

### Why XDG Base Directory?

**Pros:**
- Standard on Linux
- Respects user configuration
- Supports multi-user systems
- Better than hardcoded paths

**Fallback:** `~/.local/share` if `$XDG_DATA_HOME` not set.

### Why Backup Instead of Repair?

**Pros:**
- Never loses user data
- User can manually recover if needed
- Avoids complex recovery logic
- Fails safe (return empty, continue)

**Cons:**
- Accumulates backup files

**Conclusion:** User data preservation > automatic repair.

---

[← Back to CLAUDE.md](../CLAUDE.md) | [Testing Guide →](TESTING.md) | [Troubleshooting →](TROUBLESHOOTING.md) | [Contributing →](CONTRIBUTING.md)
