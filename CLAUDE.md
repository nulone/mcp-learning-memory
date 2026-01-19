# mcp-learning-memory — Quick Start

**MCP server for AI agent memory that learns from feedback.**

---

## 🚨 CRITICAL RULES

1. **NEVER use console.log** — ONLY console.error (MCP protocol requirement)
2. **Use .js extension in all imports** (ESM requirement)
3. **Tests run in isolated temp directories** — Never touch real user data
4. **Validation happens AFTER trimming** — Check trimmed lengths, not raw input
5. **All input is normalized** — Trim whitespace, lowercase tags, deduplicate

---

## 🛠️ Quick Commands

```bash
# Build
npm run build

# Test (81 tests)
npm test

# Run server
npm start
# or
node dist/index.js

# Verify code quality
grep -r "console.log" src/  # Should return nothing

# Clean
rm -rf dist/
```

---

## 📂 File Locations

### User Data
- `~/.local/share/ace-flash-memory/memory.json` — Main data file
- `~/.local/share/ace-flash-memory/memory.json.corrupt.*` — Automatic backups

### Source Files
- `src/` — TypeScript source code
  - `index.ts` — MCP server + request routing
  - `tools.ts` — 8 tools with mutex protection
  - `storage.ts` — Atomic file I/O + recovery
  - `validation.ts` — Input validation + normalization
  - `logger.ts` — stderr-only logging
  - `types.ts` — TypeScript interfaces
- `dist/` — Compiled JavaScript (gitignored)
- `tests/` — Integration tests (isolated environments)
- `docs/` — Detailed documentation

### Test Data (Isolated)
- `/tmp/ace-test-{random}/ace-flash-memory/memory.json`
- Auto-cleaned after tests

---

## 📚 Documentation

**For detailed information, see:**

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — System design, data flow, 6 core modules
- **[docs/TESTING.md](docs/TESTING.md)** — Test guide, how to add tests, debugging
- **[docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)** — Common issues, debugging, error handling
- **[docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)** — Best practices, how to add tools, code review

---

## ⚡ Core Concepts

### 8 MCP Tools
1. `addInsight` — Create/update insights (with overwrite support, optional sourceUrl)
2. `listIndex` — List all insights with previews and trust scores
3. `getDetail` — Get full insight content
4. `markHelpful` — Positive feedback counter
5. `markHarmful` — Negative feedback counter
6. `searchInsights` — Search with contextual ranking, trust score, and decay factor
7. `deleteInsight` — Delete an insight by ID
8. `exportMemory` — Export all insights as JSON or Markdown

### Data Model
```typescript
interface Insight {
  id: string;         // ace-000001, ace-000002, ...
  title: string;      // 1-200 chars (after trim)
  tags: string[];     // 1-10 tags, normalized (lowercase)
  content: string;    // max 10,000 chars (after trim)
  helpful: number;    // feedback counter
  harmful: number;    // feedback counter
  created: string;    // ISO timestamp (immutable)
  lastUsed: string;   // ISO timestamp (updates on access)
  sourceUrl?: string; // optional source URL (max 2000 chars)
}

// Computed fields in IndexEntry:
// trustScore = (helpful - harmful * 2) / (helpful + harmful + 1)
// warning = "Low trust score" if trustScore < 0
```

### Key Patterns
- **Mutex protection** — Prevents concurrent corruption
- **Atomic writes** — Temp file + rename pattern
- **Automatic recovery** — Corrupted files → backup + continue
- **Validation after trim** — Matches stored data

---

## 🎯 Common Tasks

### Add a New Tool
1. Add function to `src/tools.ts` (use mutex!)
2. Register in `src/index.ts` (ListTools + CallTool handlers)
3. Add tests to `tests/integration.test.ts` (GIVEN/WHEN/THEN)
4. Build and test: `npm run build && npm test`

**See:** [docs/CONTRIBUTING.md#adding-a-new-tool](docs/CONTRIBUTING.md#adding-a-new-tool)

### Debug Issues
```bash
# Check memory file
cat ~/.local/share/ace-flash-memory/memory.json | jq

# Run specific test
npm test -- --grep "should handle corrupted JSON"

# Check for console.log violations
grep -r "console.log" src/
```

**See:** [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)

### Recover from Corruption
```bash
# Automatic recovery creates backups
ls -la ~/.local/share/ace-flash-memory/*.corrupt.*

# Manual restore if needed
cp ~/.local/share/ace-flash-memory/memory.json.corrupt.2026-01-18T10-30-45-123Z \
   ~/.local/share/ace-flash-memory/memory.json
```

**See:** [docs/TROUBLESHOOTING.md#issue-memory-file-corrupted](docs/TROUBLESHOOTING.md#issue-memory-file-corrupted)

---

## ❌ What NOT to Do

- Don't use stdout for logging (breaks MCP protocol)
- Don't validate before trimming (inconsistent with stored data)
- Don't skip mutex (race conditions)
- Don't test against real user data (destructive)
- Don't forget .js extensions in imports (ESM requirement)
- Don't add features without tests (code quality)
- Don't ignore backup files (user data recovery)

**See full list:** [docs/CONTRIBUTING.md#what-not-to-do](docs/CONTRIBUTING.md#what-not-to-do)

---

## 🏗️ Project Structure

```
mcp-learning-memory/
├── src/
│   ├── index.ts       # MCP server + routing
│   ├── tools.ts       # 8 tools (mutex protected)
│   ├── storage.ts     # Atomic I/O + recovery
│   ├── validation.ts  # Input validation
│   ├── logger.ts      # stderr logging
│   └── types.ts       # TypeScript types
├── tests/
│   └── integration.test.ts  # 81 tests
├── docs/
│   ├── ARCHITECTURE.md      # System design
│   ├── TESTING.md           # Test guide
│   ├── TROUBLESHOOTING.md   # Debug help
│   └── CONTRIBUTING.md      # Best practices
├── dist/              # Compiled JS (gitignored)
├── package.json
├── tsconfig.json
└── README.md
```

---

## 🔗 Quick Links

- **Architecture**: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Testing**: [docs/TESTING.md](docs/TESTING.md)
- **Troubleshooting**: [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)
- **Contributing**: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)
