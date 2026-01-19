# Testing Guide

[← Back to CLAUDE.md](../CLAUDE.md) | [Architecture →](ARCHITECTURE.md) | [Troubleshooting →](TROUBLESHOOTING.md) | [Contributing →](CONTRIBUTING.md)

## Overview

ACE Flash Memory uses **integration tests** following the Testing Trophy approach:
- 80% integration tests (real behavior, minimal mocks)
- Tests run in isolated temporary directories
- Every test follows **GIVEN/WHEN/THEN** structure
- **57 total tests** covering all functionality

---

## Running Tests

### Basic Commands

```bash
# Run all tests
npm test

# Run with verbose output
npm test -- --reporter=verbose

# Run specific test file
npm test integration

# Run specific test by name
npm test -- --grep "should handle corrupted JSON"

# Run with coverage (if configured)
npm test -- --coverage

# Watch mode for development
npm test -- --watch
```

### Test Environment

**CRITICAL:** Tests run in isolated temporary directories and NEVER touch real user data.

```typescript
// Set XDG_DATA_HOME BEFORE importing modules
const TEST_DATA_HOME = join(tmpdir(), `ace-test-${randomBytes(8).toString('hex')}`);
process.env.XDG_DATA_HOME = TEST_DATA_HOME;

// Now safe to import
import { addInsight, listIndex, ... } from '../src/tools.js';
```

**Why This Matters:**
- Tests create/delete files freely without risk
- Parallel test runs don't interfere with each other
- Developer's real data never affected
- CI environments isolated from host

### Test Lifecycle

```typescript
describe('Test Suite', () => {
  beforeAll(async () => {
    // Create test directory
    await fs.mkdir(TEST_DATA_HOME, { recursive: true });
  });

  beforeEach(async () => {
    // Clean memory.json before each test
    const memoryPath = getMemoryPath();
    try {
      await fs.unlink(memoryPath);
    } catch {
      // File doesn't exist, that's fine
    }
  });

  afterAll(async () => {
    // Remove entire test directory
    await fs.rm(TEST_DATA_HOME, { recursive: true, force: true });
  });

  it('should do something', async () => {
    // GIVEN: setup
    // WHEN: action
    // THEN: verify
  });
});
```

---

## Test Categories (57 Tests)

### 1. addInsight Tests (13 tests)

#### Test: "should add a valid insight"
```typescript
it('should add a valid insight', async () => {
  // GIVEN: valid input
  const title = 'Test Insight';
  const tags = ['test', 'example'];
  const content = 'This is test content.';

  // WHEN: adding insight
  const result = await addInsight(title, tags, content);

  // THEN: success with correct data
  expect(result.success).toBe(true);
  expect(result.data).toMatchObject({
    id: 'ace-000001',
    title: 'Test Insight',
    tags: ['test', 'example'],
    content: 'This is test content.',
  });
});
```

#### Test: "should normalize tags (lowercase, trim, deduplicate)"
```typescript
it('should normalize tags', async () => {
  // GIVEN: messy tags
  const tags = ['  React  ', 'REACT', 'Vue', '', 'vue', 'React'];

  // WHEN: adding insight
  const result = await addInsight('Title', tags, 'Content');

  // THEN: tags normalized
  expect(result.data.tags).toEqual(['react', 'vue']);
});
```

#### Test: "should detect duplicate title without overwrite"
```typescript
it('should reject duplicate title without overwrite', async () => {
  // GIVEN: existing insight
  await addInsight('Duplicate', ['tag'], 'Content 1');

  // WHEN: adding same title without overwrite
  const result = await addInsight('Duplicate', ['tag'], 'Content 2', false);

  // THEN: error returned
  expect(result.success).toBe(false);
  expect(result.message).toContain('already exists');
});
```

#### Test: "should update insight with overwrite=true"
```typescript
it('should update insight with overwrite=true', async () => {
  // GIVEN: existing insight
  const first = await addInsight('Update Me', ['old'], 'Old content');
  const originalId = first.data.id;
  const originalCreated = first.data.created;

  // WHEN: adding with overwrite
  await new Promise(resolve => setTimeout(resolve, 10)); // Ensure timestamp differs
  const result = await addInsight('Update Me', ['new'], 'New content', true);

  // THEN: content updated, id/created preserved
  expect(result.data.id).toBe(originalId);
  expect(result.data.created).toBe(originalCreated);
  expect(result.data.tags).toEqual(['new']);
  expect(result.data.content).toBe('New content');
  expect(result.data.lastUsed).not.toBe(originalCreated);
});
```

#### Test: "should trim whitespace from title and content"
```typescript
it('should trim whitespace', async () => {
  // GIVEN: input with whitespace
  const title = '  Title with spaces  ';
  const content = '\n\nContent with newlines\n\n';

  // WHEN: adding insight
  const result = await addInsight(title, ['tag'], content);

  // THEN: whitespace trimmed
  expect(result.data.title).toBe('Title with spaces');
  expect(result.data.content).toBe('Content with newlines');
});
```

#### Test: "should reject title exceeding 200 chars"
```typescript
it('should reject long title', async () => {
  // GIVEN: title with 201 chars
  const longTitle = 'a'.repeat(201);

  // WHEN: adding insight
  const result = await addInsight(longTitle, ['tag'], 'Content');

  // THEN: validation error
  expect(result.success).toBe(false);
  expect(result.message).toContain('Title exceeds 200 characters');
});
```

#### Test: "should reject content exceeding 10,000 chars"
```typescript
it('should reject long content', async () => {
  // GIVEN: content with 10,001 chars
  const longContent = 'a'.repeat(10001);

  // WHEN: adding insight
  const result = await addInsight('Title', ['tag'], longContent);

  // THEN: validation error
  expect(result.success).toBe(false);
  expect(result.message).toContain('Content exceeds 10000 characters');
});
```

#### Test: "should reject empty tags array"
```typescript
it('should reject empty tags', async () => {
  // GIVEN: no tags
  const tags = [];

  // WHEN: adding insight
  const result = await addInsight('Title', tags, 'Content');

  // THEN: validation error
  expect(result.success).toBe(false);
  expect(result.message).toContain('At least one non-empty tag is required');
});
```

#### Test: "should reject more than 10 tags"
```typescript
it('should reject too many tags', async () => {
  // GIVEN: 11 tags
  const tags = Array.from({ length: 11 }, (_, i) => `tag${i}`);

  // WHEN: adding insight
  const result = await addInsight('Title', tags, 'Content');

  // THEN: validation error
  expect(result.success).toBe(false);
  expect(result.message).toContain('Maximum 10 tags allowed');
});
```

---

### 2. listIndex Tests (3 tests)

#### Test: "should return empty list when no insights exist"
```typescript
it('should return empty list', async () => {
  // GIVEN: no insights

  // WHEN: listing index
  const result = await listIndex();

  // THEN: empty array returned
  expect(result.success).toBe(true);
  expect(result.data).toEqual([]);
});
```

#### Test: "should list all insights with preview"
```typescript
it('should list multiple insights', async () => {
  // GIVEN: 3 insights
  await addInsight('First', ['tag1'], 'Content 1');
  await addInsight('Second', ['tag2'], 'Content 2');
  await addInsight('Third', ['tag3'], 'Content 3');

  // WHEN: listing index
  const result = await listIndex();

  // THEN: all insights returned with preview
  expect(result.data).toHaveLength(3);
  expect(result.data[0]).toMatchObject({
    id: expect.stringMatching(/^ace-\d{6}$/),
    title: expect.any(String),
    tags: expect.any(Array),
    preview: expect.any(String),
    created: expect.any(String),
    lastUsed: expect.any(String),
  });
  expect(result.data[0].preview.length).toBeLessThanOrEqual(200);
});
```

#### Test: "should sort by lastUsed descending (most recent first)"
```typescript
it('should sort by lastUsed', async () => {
  // GIVEN: 3 insights added in sequence
  await addInsight('First', ['tag'], 'Content');
  await new Promise(resolve => setTimeout(resolve, 10));
  await addInsight('Second', ['tag'], 'Content');
  await new Promise(resolve => setTimeout(resolve, 10));
  await addInsight('Third', ['tag'], 'Content');

  // WHEN: listing index
  const result = await listIndex();

  // THEN: sorted by lastUsed descending
  expect(result.data[0].title).toBe('Third');
  expect(result.data[1].title).toBe('Second');
  expect(result.data[2].title).toBe('First');
});
```

---

### 3. getDetail Tests (3 tests)

#### Test: "should return full insight content"
```typescript
it('should return full content', async () => {
  // GIVEN: insight with long content
  const longContent = 'a'.repeat(500);
  const added = await addInsight('Title', ['tag'], longContent);

  // WHEN: getting detail
  const result = await getDetail(added.data.id);

  // THEN: full content returned
  expect(result.success).toBe(true);
  expect(result.data.content).toBe(longContent);
  expect(result.data.content.length).toBe(500);
});
```

#### Test: "should update lastUsed timestamp"
```typescript
it('should update lastUsed', async () => {
  // GIVEN: existing insight
  const added = await addInsight('Title', ['tag'], 'Content');
  const originalLastUsed = added.data.lastUsed;

  // WHEN: getting detail after delay
  await new Promise(resolve => setTimeout(resolve, 10));
  const result = await getDetail(added.data.id);

  // THEN: lastUsed updated
  expect(result.data.lastUsed).not.toBe(originalLastUsed);
  expect(new Date(result.data.lastUsed).getTime())
    .toBeGreaterThan(new Date(originalLastUsed).getTime());
});
```

#### Test: "should return error for non-existent ID"
```typescript
it('should handle not found', async () => {
  // GIVEN: no insights

  // WHEN: getting non-existent ID
  const result = await getDetail('ace-999999');

  // THEN: error returned
  expect(result.success).toBe(false);
  expect(result.message).toContain('not found');
});
```

---

### 4. markHelpful Tests (4 tests)

#### Test: "should increment helpful counter"
```typescript
it('should increment helpful', async () => {
  // GIVEN: insight with helpful=0
  const added = await addInsight('Title', ['tag'], 'Content');
  expect(added.data.helpful).toBe(0);

  // WHEN: marking helpful
  const result = await markHelpful(added.data.id);

  // THEN: counter incremented
  expect(result.success).toBe(true);
  expect(result.data.helpful).toBe(1);
});
```

#### Test: "should allow multiple increments"
```typescript
it('should allow multiple increments', async () => {
  // GIVEN: existing insight
  const added = await addInsight('Title', ['tag'], 'Content');

  // WHEN: marking helpful 3 times
  await markHelpful(added.data.id);
  await markHelpful(added.data.id);
  const result = await markHelpful(added.data.id);

  // THEN: counter at 3
  expect(result.data.helpful).toBe(3);
});
```

#### Test: "should update lastUsed timestamp"
```typescript
it('should update lastUsed', async () => {
  // GIVEN: existing insight
  const added = await addInsight('Title', ['tag'], 'Content');
  const originalLastUsed = added.data.lastUsed;

  // WHEN: marking helpful after delay
  await new Promise(resolve => setTimeout(resolve, 10));
  const result = await markHelpful(added.data.id);

  // THEN: lastUsed updated
  expect(result.data.lastUsed).not.toBe(originalLastUsed);
});
```

#### Test: "should return error for non-existent ID"
```typescript
it('should handle not found', async () => {
  // GIVEN: no insights

  // WHEN: marking helpful on non-existent ID
  const result = await markHelpful('ace-999999');

  // THEN: error returned
  expect(result.success).toBe(false);
  expect(result.message).toContain('not found');
});
```

---

### 5. markHarmful Tests (4 tests)

Same structure as markHelpful tests:
1. Should increment harmful counter
2. Should allow multiple increments
3. Should update lastUsed timestamp
4. Should return error for non-existent ID

---

### 6. End-to-End Workflow Tests (2 tests)

#### Test: "should handle complete lifecycle"
```typescript
it('should handle complete lifecycle', async () => {
  // GIVEN: empty memory

  // WHEN: performing full workflow
  // 1. Add insight
  const added = await addInsight('Workflow Test', ['e2e'], 'Content');
  expect(added.success).toBe(true);

  // 2. List index
  const listed = await listIndex();
  expect(listed.data).toHaveLength(1);

  // 3. Get detail
  const detail = await getDetail(added.data.id);
  expect(detail.data.content).toBe('Content');

  // 4. Mark helpful
  const helpful = await markHelpful(added.data.id);
  expect(helpful.data.helpful).toBe(1);

  // 5. Mark harmful
  const harmful = await markHarmful(added.data.id);
  expect(harmful.data.harmful).toBe(1);

  // THEN: all operations succeeded
  expect(helpful.success && harmful.success).toBe(true);
});
```

#### Test: "should handle sequential operations"
```typescript
it('should handle sequential operations', async () => {
  // GIVEN: empty memory

  // WHEN: adding 5 insights sequentially
  for (let i = 1; i <= 5; i++) {
    await addInsight(`Insight ${i}`, [`tag${i}`], `Content ${i}`);
  }

  // THEN: all insights stored correctly
  const result = await listIndex();
  expect(result.data).toHaveLength(5);
  expect(result.data.map(i => i.title)).toContain('Insight 3');
});
```

---

### 7. Storage Atomicity Tests (2 tests)

#### Test: "should persist data across function calls"
```typescript
it('should persist data', async () => {
  // GIVEN: insight added
  const added = await addInsight('Persist Test', ['tag'], 'Content');

  // WHEN: retrieving in separate call
  const detail = await getDetail(added.data.id);

  // THEN: data matches
  expect(detail.data.title).toBe('Persist Test');
  expect(detail.data.content).toBe('Content');
});
```

#### Test: "should maintain data integrity after updates"
```typescript
it('should maintain integrity after updates', async () => {
  // GIVEN: insight with feedback
  const added = await addInsight('Title', ['tag'], 'Content');
  await markHelpful(added.data.id);
  await markHelpful(added.data.id);
  await markHarmful(added.data.id);

  // WHEN: retrieving after updates
  const detail = await getDetail(added.data.id);

  // THEN: counters correct
  expect(detail.data.helpful).toBe(2);
  expect(detail.data.harmful).toBe(1);
});
```

---

### 8. Corrupted File Recovery Tests (5 tests)

#### Test: "should recover from invalid JSON"
```typescript
it('should recover from corrupted JSON', async () => {
  // GIVEN: corrupted memory.json
  const memoryPath = getMemoryPath();
  await fs.writeFile(memoryPath, '{ invalid json }');

  // WHEN: loading memory
  const result = await addInsight('Recovery Test', ['tag'], 'Content');

  // THEN: backup created, operation succeeds
  expect(result.success).toBe(true);
  const backupFiles = await fs.readdir(dirname(memoryPath));
  expect(backupFiles.some(f => f.includes('.corrupt.'))).toBe(true);
});
```

#### Test: "should recover from invalid structure"
```typescript
it('should recover from invalid structure', async () => {
  // GIVEN: valid JSON but wrong structure
  const memoryPath = getMemoryPath();
  await fs.writeFile(memoryPath, JSON.stringify({ wrong: 'structure' }));

  // WHEN: loading memory
  const result = await listIndex();

  // THEN: returns empty, backup created
  expect(result.data).toEqual([]);
  const backupFiles = await fs.readdir(dirname(memoryPath));
  expect(backupFiles.some(f => f.includes('.corrupt.'))).toBe(true);
});
```

#### Test: "should recover from invalid insights array"
```typescript
it('should recover from invalid insights', async () => {
  // GIVEN: insights array with invalid items
  const memoryPath = getMemoryPath();
  await fs.writeFile(memoryPath, JSON.stringify({
    insights: [
      { id: 'ace-000001' }, // missing required fields
    ]
  }));

  // WHEN: loading memory
  const result = await listIndex();

  // THEN: returns empty, backup created
  expect(result.data).toEqual([]);
});
```

#### Test: "should create timestamped backup files"
```typescript
it('should create timestamped backups', async () => {
  // GIVEN: corrupted file
  const memoryPath = getMemoryPath();
  await fs.writeFile(memoryPath, 'corrupted');

  // WHEN: loading triggers recovery
  await loadMemory();

  // THEN: backup file exists with timestamp
  const backupFiles = await fs.readdir(dirname(memoryPath));
  const backup = backupFiles.find(f => f.match(/memory\.json\.corrupt\.\d{4}-\d{2}-\d{2}/));
  expect(backup).toBeDefined();
});
```

#### Test: "should continue operations after recovery"
```typescript
it('should continue after recovery', async () => {
  // GIVEN: corrupted file recovered
  const memoryPath = getMemoryPath();
  await fs.writeFile(memoryPath, 'corrupted');
  await addInsight('First', ['tag'], 'Content'); // Triggers recovery

  // WHEN: performing more operations
  await addInsight('Second', ['tag'], 'Content');
  const result = await listIndex();

  // THEN: operations succeed normally
  expect(result.data).toHaveLength(2);
  expect(result.data.map(i => i.title)).toEqual(['Second', 'First']);
});
```

---

## Writing New Tests

### Test Template

```typescript
describe('Feature Name', () => {
  it('should do something specific', async () => {
    // GIVEN: setup preconditions
    const input = 'test data';

    // WHEN: perform action
    const result = await functionUnderTest(input);

    // THEN: verify outcome
    expect(result.success).toBe(true);
    expect(result.data).toMatchObject({ expected: 'value' });
  });
});
```

### Best Practices

1. **Use GIVEN/WHEN/THEN comments**: Makes tests self-documenting
2. **One assertion per test**: Test one behavior at a time
3. **Descriptive test names**: "should reject empty title" not "test validation"
4. **Test both happy and sad paths**: Success AND failure cases
5. **Avoid mocks**: Use real functions, test actual behavior
6. **Cleanup automatically**: Use beforeEach/afterAll hooks
7. **Use async/await**: All tools are async
8. **Test edge cases**: Empty arrays, max lengths, special characters

### Common Assertions

```typescript
// Success/failure
expect(result.success).toBe(true);
expect(result.success).toBe(false);

// Error messages
expect(result.message).toContain('expected text');
expect(result.message).toMatch(/regex pattern/);

// Data structure
expect(result.data).toMatchObject({ field: 'value' });
expect(result.data).toHaveProperty('id');

// Arrays
expect(result.data).toHaveLength(3);
expect(result.data).toContain('item');
expect(result.data.map(i => i.title)).toEqual(['a', 'b', 'c']);

// Timestamps
expect(result.data.created).toMatch(/^\d{4}-\d{2}-\d{2}T/);
expect(new Date(result.data.lastUsed).getTime())
  .toBeGreaterThan(new Date(originalTime).getTime());

// IDs
expect(result.data.id).toMatch(/^ace-\d{6}$/);
```

---

## Debugging Failed Tests

### View Test Output

```bash
# Verbose output
npm test -- --reporter=verbose

# Only failed tests
npm test -- --reporter=verbose | grep -A 10 "FAIL"

# Single test
npm test -- --grep "should handle corrupted JSON"
```

### Inspect Test Data

```typescript
it('should debug data', async () => {
  const result = await addInsight('Debug', ['tag'], 'Content');

  // Print result for debugging
  console.error('DEBUG:', JSON.stringify(result, null, 2));

  expect(result.success).toBe(true);
});
```

### Check Test Files

```bash
# View test memory.json
cat /tmp/ace-test-*/ace-flash-memory/memory.json | jq

# List test directory
ls -la /tmp/ace-test-*/ace-flash-memory/
```

### Common Issues

**Issue: Tests fail with "file not found"**
```typescript
// ✅ CORRECT: Set env BEFORE imports
process.env.XDG_DATA_HOME = TEST_DATA_HOME;
import { addInsight } from '../src/tools.js';

// ❌ WRONG: Imports before env
import { addInsight } from '../src/tools.js';
process.env.XDG_DATA_HOME = TEST_DATA_HOME;
```

**Issue: Tests interfere with each other**
```typescript
// ✅ CORRECT: Clean before each test
beforeEach(async () => {
  await fs.unlink(getMemoryPath()).catch(() => {});
});
```

**Issue: Timing-dependent failures**
```typescript
// ✅ CORRECT: Add small delay
await new Promise(resolve => setTimeout(resolve, 10));
await markHelpful(id);
```

---

## Continuous Integration

### GitHub Actions Setup

```yaml
name: Tests
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '20'
      - run: npm ci
      - run: npm run build
      - run: npm test
```

### Local Pre-commit Hook

```bash
#!/bin/bash
# .git/hooks/pre-commit

npm run build && npm test

if [ $? -ne 0 ]; then
  echo "Tests failed. Commit aborted."
  exit 1
fi
```

---

[← Back to CLAUDE.md](../CLAUDE.md) | [Architecture →](ARCHITECTURE.md) | [Troubleshooting →](TROUBLESHOOTING.md) | [Contributing →](CONTRIBUTING.md)
