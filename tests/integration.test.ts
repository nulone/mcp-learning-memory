/**
 * Integration tests for all 5 tools
 *
 * IMPORTANT: Tests use isolated temp directory to avoid touching real user data.
 * XDG_DATA_HOME is set BEFORE importing tools to ensure storage.ts uses test path.
 */

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { randomBytes } from 'crypto';

// Create isolated test directory BEFORE importing any modules that use storage
const TEST_DATA_HOME = join(tmpdir(), `ace-test-${randomBytes(8).toString('hex')}`);
process.env.XDG_DATA_HOME = TEST_DATA_HOME;

// Now import tools - they will use our isolated test directory
import { addInsight, listIndex, getDetail, markHelpful, markHarmful, searchInsights, deleteInsight, exportMemory } from '../src/tools.js';
import { LIMITS } from '../src/validation.js';

const TEST_MEMORY_DIR = join(TEST_DATA_HOME, 'ace-flash-memory');
const TEST_MEMORY_PATH = join(TEST_MEMORY_DIR, 'memory.json');

// Helper to generate unique titles to avoid duplicate detection
let testCounter = 0;
function uniqueTitle(base: string): string {
  return `${base}_${Date.now()}_${++testCounter}`;
}

// Helper to recursively remove directory
async function rmrf(dir: string): Promise<void> {
  try {
    await fs.rm(dir, { recursive: true, force: true });
  } catch {
    // Ignore errors
  }
}

describe('Integration Tests - All 5 Tools', () => {
  beforeAll(async () => {
    // Create isolated test directory
    await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
  });

  beforeEach(async () => {
    // Start each test with clean slate
    try {
      await fs.unlink(TEST_MEMORY_PATH);
    } catch {
      // File doesn't exist, that's fine
    }
  });

  afterAll(async () => {
    // Clean up entire test directory
    await rmrf(TEST_DATA_HOME);
  });

  describe('addInsight', () => {
    it('should successfully add a valid insight', async () => {
      // GIVEN: valid input
      const title = uniqueTitle('Test Insight');
      const tags = ['testing', 'vitest'];
      const content = 'This is test content';

      // WHEN: adding the insight
      const result = await addInsight(title, tags, content);

      // THEN: should succeed and return an ID
      expect(result.success).toBe(true);
      expect(result.message).toContain('Insight added successfully');
      expect(result.data).toHaveProperty('id');
      expect(typeof (result.data as { id: string }).id).toBe('string');
    });

    it('should normalize tags to lowercase and trim whitespace', async () => {
      // GIVEN: tags with mixed case and whitespace
      const result = await addInsight(
        uniqueTitle('Test'),
        ['  Testing  ', 'VITEST', 'Integration'],
        'Content'
      );

      // WHEN: retrieving the insight
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ tags: string[] }>)[0];

      // THEN: tags should be normalized
      expect(insight.tags).toEqual(['testing', 'vitest', 'integration']);
    });

    it('should remove duplicate tags after normalization', async () => {
      // GIVEN: tags with duplicates (case-insensitive)
      const result = await addInsight(
        uniqueTitle('Test Duplicates'),
        ['Tag1', 'tag1', 'TAG1', 'Tag2', 'tag2'],
        'Content'
      );

      // WHEN: retrieving the insight
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ tags: string[] }>)[0];

      // THEN: duplicates should be removed
      expect(insight.tags).toEqual(['tag1', 'tag2']);
      expect(insight.tags).toHaveLength(2);
    });

    it('should reject empty title', async () => {
      // GIVEN: empty title
      const result = await addInsight('', ['tag'], 'content');

      // THEN: should fail with appropriate message
      expect(result.success).toBe(false);
      expect(result.message).toBe('Title is required');
    });

    it('should reject title exceeding max length', async () => {
      // GIVEN: title exceeding TITLE_MAX
      const longTitle = 'a'.repeat(LIMITS.TITLE_MAX + 1);
      const result = await addInsight(longTitle, ['tag'], 'content');

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toContain(`Title exceeds ${LIMITS.TITLE_MAX}`);
    });

    it('should reject too many tags', async () => {
      // GIVEN: more tags than TAGS_MAX
      const tooManyTags = Array.from({ length: LIMITS.TAGS_MAX + 1 }, (_, i) => `tag${i}`);
      const result = await addInsight('Title', tooManyTags, 'content');

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toContain(`Maximum ${LIMITS.TAGS_MAX} tags`);
    });

    it('should reject tag exceeding max length', async () => {
      // GIVEN: tag exceeding TAG_LENGTH_MAX
      const longTag = 'a'.repeat(LIMITS.TAG_LENGTH_MAX + 1);
      const result = await addInsight('Title', [longTag], 'content');

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toContain(`Tag exceeds ${LIMITS.TAG_LENGTH_MAX}`);
    });

    it('should reject empty content', async () => {
      // GIVEN: empty content
      const result = await addInsight('Title', ['tag'], '');

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe('Content is required');
    });

    it('should reject content exceeding max length', async () => {
      // GIVEN: content exceeding CONTENT_MAX
      const longContent = 'a'.repeat(LIMITS.CONTENT_MAX + 1);
      const result = await addInsight('Title', ['tag'], longContent);

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toContain(`Content exceeds ${LIMITS.CONTENT_MAX}`);
    });

    it('should validate length after trimming whitespace', async () => {
      // GIVEN: title with excessive padding that becomes short after trim
      const paddedTitle = '   x   '; // 7 chars with spaces, 1 char after trim
      const result = await addInsight(paddedTitle, ['tag'], 'content');

      // THEN: should succeed (trimmed length is checked)
      expect(result.success).toBe(true);
    });

    it('should reject all-whitespace tags', async () => {
      // GIVEN: tags that are only whitespace
      const result = await addInsight('Title', ['   ', '\t\t', '  '], 'Content');

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe('At least one non-empty tag is required');
    });

    it('should overwrite existing insight including title', async () => {
      // GIVEN: an existing insight with specific title case
      const originalTitle = 'Bug Fix';
      await addInsight(originalTitle, ['bug'], 'Original content');

      // WHEN: overwriting with different title case
      const newTitle = 'bug fix'; // lowercase
      const result = await addInsight(newTitle, ['bugfix'], 'New content', true);

      // THEN: should succeed and update title
      expect(result.success).toBe(true);
      const detail = await getDetail((result.data as { id: string }).id);
      const insight = detail.data as { title: string; tags: string[]; content: string };

      expect(insight.title).toBe(newTitle); // Title should be updated
      expect(insight.tags).toEqual(['bugfix']);
      expect(insight.content).toBe('New content');
    });

    it('should set created and lastUsed timestamps', async () => {
      // GIVEN: valid input
      const before = Date.now();
      await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const after = Date.now();

      // WHEN: retrieving the insight
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ created: string; lastUsed: string }>)[0];

      // THEN: timestamps should be within expected range
      const createdTime = new Date(insight.created).getTime();
      expect(createdTime).toBeGreaterThanOrEqual(before);
      expect(createdTime).toBeLessThanOrEqual(after);
      expect(insight.lastUsed).toEqual(insight.created);
    });
  });

  describe('listIndex', () => {
    it('should return empty array when no insights exist', async () => {
      // GIVEN: no insights
      // WHEN: listing index
      const result = await listIndex();

      // THEN: should return empty array
      expect(result.success).toBe(true);
      expect(result.message).toBe('Found 0 insights');
      expect(result.data).toEqual([]);
    });

    it('should return all insights with index fields only', async () => {
      // GIVEN: multiple insights
      await addInsight(uniqueTitle('First'), ['tag1'], 'content1');
      await addInsight(uniqueTitle('Second'), ['tag2'], 'content2');

      // WHEN: listing index
      const result = await listIndex();
      const insights = result.data as Array<{
        id: string;
        title: string;
        tags: string[];
        helpful: number;
        harmful: number;
        created: string;
        lastUsed: string;
      }>;

      // THEN: should return both insights without content field
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(2);
      expect(insights[0]).toHaveProperty('id');
      expect(insights[0]).toHaveProperty('title');
      expect(insights[0]).toHaveProperty('tags');
      expect(insights[0]).toHaveProperty('helpful');
      expect(insights[0]).toHaveProperty('harmful');
      expect(insights[0]).toHaveProperty('created');
      expect(insights[0]).toHaveProperty('lastUsed');
      expect(insights[0]).not.toHaveProperty('content');
    });

    it('should sort insights by lastUsed (most recent first)', async () => {
      // GIVEN: three insights added in sequence with delays to ensure different timestamps
      const result1 = await addInsight(uniqueTitle('First'), ['tag1'], 'content1');
      const id1 = (result1.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result2 = await addInsight(uniqueTitle('Second'), ['tag2'], 'content2');
      const id2 = (result2.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result3 = await addInsight(uniqueTitle('Third'), ['tag3'], 'content3');
      const id3 = (result3.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: accessing the first insight (updates lastUsed)
      await getDetail(id1);

      // THEN: first insight should now be at the top
      const listResult = await listIndex();
      const insights = listResult.data as Array<{ id: string }>;

      expect(insights[0].id).toBe(id1); // Most recently used
      expect(insights[1].id).toBe(id3); // Most recently added
      expect(insights[2].id).toBe(id2); // Oldest
    });
  });

  describe('getDetail', () => {
    it('should return full insight details including content', async () => {
      // GIVEN: an insight
      const title = uniqueTitle('Test Insight');
      const tags = ['test'];
      const content = 'This is the full content';
      const addResult = await addInsight(title, tags, content);
      const id = (addResult.data as { id: string }).id;

      // WHEN: getting detail
      const result = await getDetail(id);
      const insight = result.data as {
        id: string;
        title: string;
        tags: string[];
        content: string;
        helpful: number;
        harmful: number;
        created: string;
        lastUsed: string;
      };

      // THEN: should return full insight
      expect(result.success).toBe(true);
      expect(insight.id).toBe(id);
      expect(insight.title).toBe(title);
      expect(insight.tags).toEqual(tags);
      expect(insight.content).toBe(content);
      expect(insight.helpful).toBe(0);
      expect(insight.harmful).toBe(0);
    });

    it('should update lastUsed timestamp when accessed', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      // Get initial lastUsed
      const listResult1 = await listIndex();
      const initialLastUsed = (listResult1.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      // Wait a bit to ensure timestamp difference
      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: accessing detail
      await getDetail(id);

      // THEN: lastUsed should be updated
      const listResult2 = await listIndex();
      const updatedLastUsed = (listResult2.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      expect(new Date(updatedLastUsed).getTime()).toBeGreaterThan(new Date(initialLastUsed).getTime());
    });

    it('should fail when insight does not exist', async () => {
      // GIVEN: non-existent ID
      const fakeId = 'nonexistent-id';

      // WHEN: getting detail
      const result = await getDetail(fakeId);

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe(`Insight not found: ${fakeId}`);
      expect(result.data).toBeUndefined();
    });
  });

  describe('markHelpful', () => {
    it('should increment helpful count', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      // WHEN: marking as helpful
      const result = await markHelpful(id);

      // THEN: count should increment
      expect(result.success).toBe(true);
      expect(result.message).toContain('count: 1');
      expect((result.data as { helpful: number }).helpful).toBe(1);
    });

    it('should increment helpful count multiple times', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      // WHEN: marking as helpful three times
      await markHelpful(id);
      await markHelpful(id);
      const result = await markHelpful(id);

      // THEN: count should be 3
      expect(result.success).toBe(true);
      expect((result.data as { helpful: number }).helpful).toBe(3);

      // Verify in storage
      const detailResult = await getDetail(id);
      const insight = detailResult.data as { helpful: number };
      expect(insight.helpful).toBe(3);
    });

    it('should update lastUsed timestamp', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      const listResult1 = await listIndex();
      const initialLastUsed = (listResult1.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: marking as helpful
      await markHelpful(id);

      // THEN: lastUsed should be updated
      const listResult2 = await listIndex();
      const updatedLastUsed = (listResult2.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      expect(new Date(updatedLastUsed).getTime()).toBeGreaterThan(new Date(initialLastUsed).getTime());
    });

    it('should fail when insight does not exist', async () => {
      // GIVEN: non-existent ID
      const fakeId = 'nonexistent-id';

      // WHEN: marking as helpful
      const result = await markHelpful(fakeId);

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe(`Insight not found: ${fakeId}`);
    });
  });

  describe('markHarmful', () => {
    it('should increment harmful count', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      // WHEN: marking as harmful
      const result = await markHarmful(id);

      // THEN: count should increment
      expect(result.success).toBe(true);
      expect(result.message).toContain('count: 1');
      expect((result.data as { harmful: number }).harmful).toBe(1);
    });

    it('should increment harmful count multiple times', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      // WHEN: marking as harmful three times
      await markHarmful(id);
      await markHarmful(id);
      const result = await markHarmful(id);

      // THEN: count should be 3
      expect(result.success).toBe(true);
      expect((result.data as { harmful: number }).harmful).toBe(3);

      // Verify in storage
      const detailResult = await getDetail(id);
      const insight = detailResult.data as { harmful: number };
      expect(insight.harmful).toBe(3);
    });

    it('should update lastUsed timestamp', async () => {
      // GIVEN: an insight
      const addResult = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (addResult.data as { id: string }).id;

      const listResult1 = await listIndex();
      const initialLastUsed = (listResult1.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: marking as harmful
      await markHarmful(id);

      // THEN: lastUsed should be updated
      const listResult2 = await listIndex();
      const updatedLastUsed = (listResult2.data as Array<{ id: string; lastUsed: string }>).find(
        i => i.id === id
      )!.lastUsed;

      expect(new Date(updatedLastUsed).getTime()).toBeGreaterThan(new Date(initialLastUsed).getTime());
    });

    it('should fail when insight does not exist', async () => {
      // GIVEN: non-existent ID
      const fakeId = 'nonexistent-id';

      // WHEN: marking as harmful
      const result = await markHarmful(fakeId);

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe(`Insight not found: ${fakeId}`);
    });
  });

  describe('End-to-End Workflow', () => {
    it('should support complete insight lifecycle', async () => {
      // GIVEN: starting with empty memory
      // WHEN: adding multiple insights with delays to ensure different timestamps
      const title1 = uniqueTitle('Bug Fix');
      const result1 = await addInsight(title1, ['bug', 'typescript'], 'Fixed null pointer');
      const id1 = (result1.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result2 = await addInsight(uniqueTitle('Feature'), ['feature', 'react'], 'Added dark mode');
      const id2 = (result2.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result3 = await addInsight(uniqueTitle('Refactor'), ['refactor'], 'Improved performance');
      const id3 = (result3.data as { id: string }).id;

      // THEN: all insights should be retrievable
      const listResult = await listIndex();
      expect((listResult.data as Array<unknown>)).toHaveLength(3);

      // WHEN: accessing specific insight
      const detailResult = await getDetail(id1);
      expect((detailResult.data as { title: string }).title).toBe(title1);

      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: marking feedback
      await markHelpful(id1);
      await markHelpful(id1);
      await markHarmful(id2);

      // THEN: feedback should be tracked
      const detail1 = await getDetail(id1);
      expect((detail1.data as { helpful: number }).helpful).toBe(2);

      const detail2 = await getDetail(id2);
      expect((detail2.data as { harmful: number }).harmful).toBe(1);

      await new Promise(resolve => setTimeout(resolve, 10));

      // WHEN: accessing insights, sort order should update
      await getDetail(id3);
      const finalList = await listIndex();
      const insights = finalList.data as Array<{ id: string }>;

      // THEN: most recently accessed should be first
      expect(insights[0].id).toBe(id3);
    });

    it('should handle sequential operations correctly', async () => {
      // GIVEN: multiple add operations
      // WHEN: adding insights sequentially
      const result1 = await addInsight(uniqueTitle('Sequential Alpha'), ['tag1'], 'content1');
      const result2 = await addInsight(uniqueTitle('Sequential Beta'), ['tag2'], 'content2');
      const result3 = await addInsight(uniqueTitle('Sequential Gamma'), ['tag3'], 'content3');
      const results = [result1, result2, result3];

      // THEN: all should succeed
      expect(results.every(r => r.success)).toBe(true);

      // WHEN: listing all insights
      const listResult = await listIndex();

      // THEN: all three should be present
      expect((listResult.data as Array<unknown>)).toHaveLength(3);

      // WHEN: performing feedback operations sequentially to avoid race conditions
      const ids = results.map(r => (r.data as { id: string }).id);
      await markHelpful(ids[0]);
      await markHarmful(ids[1]);
      await markHelpful(ids[2]);

      // THEN: all feedback should be recorded
      const detail0 = await getDetail(ids[0]);
      const detail1 = await getDetail(ids[1]);
      const detail2 = await getDetail(ids[2]);

      expect((detail0.data as { helpful: number }).helpful).toBe(1);
      expect((detail1.data as { harmful: number }).harmful).toBe(1);
      expect((detail2.data as { helpful: number }).helpful).toBe(1);
    });
  });

  describe('Storage Atomicity', () => {
    it('should persist insights across function calls', async () => {
      // GIVEN: adding an insight
      const title = uniqueTitle('Persistent');
      const result = await addInsight(title, ['tag'], 'content');
      const id = (result.data as { id: string }).id;

      // WHEN: reading from disk in a new operation
      const detailResult = await getDetail(id);

      // THEN: insight should be retrievable
      expect(detailResult.success).toBe(true);
      expect((detailResult.data as { title: string }).title).toBe(title);
    });

    it('should maintain data integrity after multiple updates', async () => {
      // GIVEN: an insight with multiple operations
      const result = await addInsight(uniqueTitle('Title'), ['tag'], 'content');
      const id = (result.data as { id: string }).id;

      // WHEN: performing multiple updates
      await markHelpful(id);
      await markHarmful(id);
      await markHelpful(id);
      await getDetail(id);

      // THEN: all updates should be persisted correctly
      const finalDetail = await getDetail(id);
      const insight = finalDetail.data as { helpful: number; harmful: number };

      expect(insight.helpful).toBe(2);
      expect(insight.harmful).toBe(1);
    });
  });

  describe('Corrupted File Recovery', () => {
    it('should recover from corrupted JSON file', async () => {
      // GIVEN: a corrupted JSON file
      await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
      await fs.writeFile(TEST_MEMORY_PATH, '{invalid json content', 'utf-8');

      // WHEN: trying to list insights
      const result = await listIndex();

      // THEN: should return empty list (graceful recovery)
      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('should recover from invalid memory structure', async () => {
      // GIVEN: a JSON file with invalid structure (missing insights array)
      await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
      await fs.writeFile(TEST_MEMORY_PATH, '{"foo": "bar"}', 'utf-8');

      // WHEN: trying to list insights
      const result = await listIndex();

      // THEN: should return empty list (graceful recovery)
      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('should recover from insights array with invalid objects', async () => {
      // GIVEN: a JSON file with insights array containing invalid objects
      await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
      await fs.writeFile(
        TEST_MEMORY_PATH,
        JSON.stringify({
          insights: [
            { id: 'test', title: 'Valid' }, // Missing required fields
            'not an object', // Wrong type
          ],
        }),
        'utf-8'
      );

      // WHEN: trying to list insights
      const result = await listIndex();

      // THEN: should return empty list (graceful recovery)
      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });

    it('should create backup of corrupted file', async () => {
      // GIVEN: count existing backup files before test
      await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
      const filesBefore = await fs.readdir(TEST_MEMORY_DIR);
      const backupCountBefore = filesBefore.filter(f => f.includes('.corrupt.')).length;

      // GIVEN: a corrupted JSON file
      await fs.writeFile(TEST_MEMORY_PATH, '{corrupted', 'utf-8');

      // WHEN: trying to load memory (via listIndex)
      await listIndex();

      // THEN: a new backup file should have been created
      const filesAfter = await fs.readdir(TEST_MEMORY_DIR);
      const backupCountAfter = filesAfter.filter(f => f.includes('.corrupt.')).length;
      expect(backupCountAfter).toBe(backupCountBefore + 1);
    });

    it('should allow adding insights after recovery from corruption', async () => {
      // GIVEN: a corrupted JSON file
      await fs.mkdir(TEST_MEMORY_DIR, { recursive: true });
      await fs.writeFile(TEST_MEMORY_PATH, 'not valid json', 'utf-8');

      // WHEN: adding a new insight after recovery
      const result = await addInsight(uniqueTitle('After Recovery'), ['test'], 'content');

      // THEN: should succeed
      expect(result.success).toBe(true);
      expect(result.data).toHaveProperty('id');

      // AND: the insight should be retrievable
      const listResult = await listIndex();
      expect((listResult.data as Array<unknown>)).toHaveLength(1);
    });
  });

  describe('Feature 1: Multi-tag Filters', () => {
    it('should filter by tags with AND logic', async () => {
      // GIVEN: insights with different tag combinations
      await addInsight(uniqueTitle('TypeScript Guide'), ['typescript', 'tutorial'], 'TypeScript content');
      await addInsight(uniqueTitle('React Guide'), ['react', 'tutorial'], 'React content');
      await addInsight(uniqueTitle('TypeScript React'), ['typescript', 'react', 'tutorial'], 'TS + React content');

      // WHEN: filtering by multiple tags
      const result = await listIndex({ tags: ['typescript', 'tutorial'] });
      const insights = result.data as Array<{ title: string; tags: string[] }>;

      // THEN: should only return insights with ALL specified tags
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(2);
      expect(insights.every(i => i.tags.includes('typescript') && i.tags.includes('tutorial'))).toBe(true);
    });

    it('should normalize filter tags to lowercase', async () => {
      // GIVEN: insight with lowercase tags
      await addInsight(uniqueTitle('Test'), ['typescript', 'testing'], 'Content');

      // WHEN: filtering with mixed case tags
      const result = await listIndex({ tags: ['TypeScript', 'TESTING'] });
      const insights = result.data as Array<unknown>;

      // THEN: should find the insight (case-insensitive match)
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(1);
    });

    it('should filter by minHelpful', async () => {
      // GIVEN: insights with different helpful counts
      const result1 = await addInsight(uniqueTitle('Low'), ['tag'], 'Content 1');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('Medium'), ['tag'], 'Content 2');
      const id2 = (result2.data as { id: string }).id;

      const result3 = await addInsight(uniqueTitle('High'), ['tag'], 'Content 3');
      const id3 = (result3.data as { id: string }).id;

      // Set different helpful counts
      await markHelpful(id2);
      await markHelpful(id2);
      await markHelpful(id3);
      await markHelpful(id3);
      await markHelpful(id3);

      // WHEN: filtering by minHelpful = 2
      const result = await listIndex({ minHelpful: 2 });
      const insights = result.data as Array<{ id: string; helpful: number }>;

      // THEN: should only return insights with helpful >= 2
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(2);
      expect(insights.every(i => i.helpful >= 2)).toBe(true);
    });

    it('should sort by created date', async () => {
      // GIVEN: three insights created in sequence
      const result1 = await addInsight(uniqueTitle('First'), ['tag'], 'Content 1');
      const id1 = (result1.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result2 = await addInsight(uniqueTitle('Second'), ['tag'], 'Content 2');
      const id2 = (result2.data as { id: string }).id;

      await new Promise(resolve => setTimeout(resolve, 10));

      const result3 = await addInsight(uniqueTitle('Third'), ['tag'], 'Content 3');
      const id3 = (result3.data as { id: string }).id;

      // WHEN: sorting by created
      const result = await listIndex({ sortBy: 'created' });
      const insights = result.data as Array<{ id: string }>;

      // THEN: should be sorted by creation date (newest first)
      expect(insights[0].id).toBe(id3);
      expect(insights[1].id).toBe(id2);
      expect(insights[2].id).toBe(id1);
    });

    it('should sort by helpful count', async () => {
      // GIVEN: insights with different helpful counts
      const result1 = await addInsight(uniqueTitle('Low'), ['tag'], 'Content 1');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('Medium'), ['tag'], 'Content 2');
      const id2 = (result2.data as { id: string }).id;

      const result3 = await addInsight(uniqueTitle('High'), ['tag'], 'Content 3');
      const id3 = (result3.data as { id: string }).id;

      // Set different helpful counts
      await markHelpful(id2);
      await markHelpful(id3);
      await markHelpful(id3);
      await markHelpful(id3);

      // WHEN: sorting by helpful
      const result = await listIndex({ sortBy: 'helpful' });
      const insights = result.data as Array<{ id: string; helpful: number }>;

      // THEN: should be sorted by helpful count (highest first)
      expect(insights[0].id).toBe(id3); // helpful: 3
      expect(insights[1].id).toBe(id2); // helpful: 1
      expect(insights[2].id).toBe(id1); // helpful: 0
    });

    it('should apply limit correctly', async () => {
      // GIVEN: 5 insights
      await addInsight(uniqueTitle('One'), ['tag'], 'Content 1');
      await addInsight(uniqueTitle('Two'), ['tag'], 'Content 2');
      await addInsight(uniqueTitle('Three'), ['tag'], 'Content 3');
      await addInsight(uniqueTitle('Four'), ['tag'], 'Content 4');
      await addInsight(uniqueTitle('Five'), ['tag'], 'Content 5');

      // WHEN: limiting to 3
      const result = await listIndex({ limit: 3 });
      const insights = result.data as Array<unknown>;

      // THEN: should only return 3 insights
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(3);
      expect(result.message).toContain('showing 3');
    });

    it('should combine multiple filters', async () => {
      // GIVEN: insights with various combinations
      const result1 = await addInsight(uniqueTitle('TypeScript Tutorial'), ['typescript', 'tutorial'], 'TS content');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('React Tutorial'), ['react', 'tutorial'], 'React content');
      const id2 = (result2.data as { id: string }).id;

      const result3 = await addInsight(uniqueTitle('TypeScript Advanced'), ['typescript', 'tutorial'], 'Advanced TS');
      const id3 = (result3.data as { id: string }).id;

      // Set helpful counts
      await markHelpful(id1);
      await markHelpful(id3);
      await markHelpful(id3);

      // WHEN: combining tag filter, minHelpful, and sortBy
      const result = await listIndex({
        tags: ['typescript', 'tutorial'],
        minHelpful: 1,
        sortBy: 'helpful',
        limit: 10,
      });
      const insights = result.data as Array<{ id: string; helpful: number; tags: string[] }>;

      // THEN: should apply all filters correctly
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(2);
      expect(insights[0].id).toBe(id3); // helpful: 2
      expect(insights[1].id).toBe(id1); // helpful: 1
      expect(insights.every(i => i.tags.includes('typescript') && i.tags.includes('tutorial'))).toBe(true);
    });
  });

  describe('Feature 2: Auto-deduplication', () => {
    it('should detect similar titles with Levenshtein distance < 3', async () => {
      // GIVEN: an existing insight
      await addInsight('Bug Fix', ['bug'], 'Fixed a bug');

      // WHEN: trying to add a similar title (distance = 2)
      const result = await addInsight('Bux Fix', ['bug'], 'Another fix');

      // THEN: should reject as duplicate
      expect(result.success).toBe(false);
      expect(result.message).toContain('Similar title found');
      expect(result.data).toMatchObject({
        duplicate: true,
        existingTitle: 'Bug Fix',
      });
      expect((result.data as { existingId: string }).existingId).toBeDefined();
    });

    it('should allow sufficiently different titles with distance >= 3', async () => {
      // GIVEN: an existing insight
      await addInsight('Bug Fix', ['bug'], 'Fixed a bug');

      // WHEN: trying to add a different title (distance >= 3)
      const result = await addInsight('Bug Fixes', ['bug'], 'Multiple fixes'); // distance = 2

      // THEN: should succeed (wait, "Bug Fixes" has distance of 2, let me use a different example)
      // Actually, let me check: "Bug Fix" vs "Bug Fixes" - the difference is just 'es' at the end
      // Insert: 2 chars (e, s) = distance of 2, which is < 3, so it should be rejected
      // Let me use a title with distance >= 3
      const result2 = await addInsight('Feature Added', ['feature'], 'New feature'); // distance > 3

      expect(result2.success).toBe(true);
    });

    it('should detect case-insensitive exact matches', async () => {
      // GIVEN: an existing insight
      await addInsight('TypeScript Guide', ['typescript'], 'A guide');

      // WHEN: trying to add the same title with different case
      const result = await addInsight('typescript guide', ['ts'], 'Another guide');

      // THEN: should reject as duplicate
      expect(result.success).toBe(false);
      expect(result.message).toContain('Similar title found');
      expect(result.data).toMatchObject({
        duplicate: true,
        existingTitle: 'TypeScript Guide',
      });
    });

    it('should overwrite similar insight when overwrite=true', async () => {
      // GIVEN: an existing insight
      const result1 = await addInsight('Bug Fix', ['bug'], 'Original content');
      const id1 = (result1.data as { id: string }).id;

      // WHEN: overwriting with similar title
      const result2 = await addInsight('Bux Fix', ['bugfix'], 'New content', true);

      // THEN: should succeed and update the insight
      expect(result2.success).toBe(true);
      expect((result2.data as { id: string }).id).toBe(id1); // Same ID
      expect((result2.data as { overwritten: boolean }).overwritten).toBe(true);

      // Verify the update
      const detail = await getDetail(id1);
      const insight = detail.data as { title: string; content: string; tags: string[] };
      expect(insight.title).toBe('Bux Fix'); // Title updated
      expect(insight.content).toBe('New content');
      expect(insight.tags).toEqual(['bugfix']);
    });

    it('should check all insights for similarity', async () => {
      // GIVEN: multiple existing insights
      await addInsight('First Insight', ['tag1'], 'Content 1');
      await addInsight('Second Insight', ['tag2'], 'Content 2');
      await addInsight('Third Insight', ['tag3'], 'Content 3');

      // WHEN: trying to add a similar title to the second one
      const result = await addInsight('Secund Insight', ['tag'], 'New content'); // Similar to "Second Insight"

      // THEN: should detect the similarity
      expect(result.success).toBe(false);
      expect(result.message).toContain('Similar title found');
      expect((result.data as { existingTitle: string }).existingTitle).toBe('Second Insight');
    });

    it('should prioritize first match found when multiple similar titles exist', async () => {
      // GIVEN: multiple insights with similar titles
      await addInsight('Bug Fix', ['bug1'], 'First fix');
      await addInsight('Bux Fix', ['bug2'], 'Second fix', true); // This should overwrite the first
      await addInsight('Feature', ['feature'], 'Feature content');

      // WHEN: trying to add another similar title
      const result = await addInsight('Bug Fyx', ['bug3'], 'Third fix'); // distance < 3 from "Bux Fix"

      // THEN: should detect similarity with the existing insight
      expect(result.success).toBe(false);
      expect(result.message).toContain('Similar title found');
    });

    it('should allow very short titles with distance < 3 if not exact match', async () => {
      // GIVEN: a very short title (1-2 chars)
      await addInsight('Go', ['language'], 'Go programming language');

      // WHEN: adding another short title with distance = 2
      const result = await addInsight('Do', ['action'], 'Do something'); // distance("Go", "Do") = 1

      // THEN: should succeed (distance check skipped for titles < 3 chars)
      expect(result.success).toBe(true);
    });

    it('should reject exact match for short titles', async () => {
      // GIVEN: a short title
      await addInsight('API', ['programming'], 'API guide');

      // WHEN: adding exact match with different case
      const result = await addInsight('api', ['dev'], 'Another API');

      // THEN: should reject (exact match still enforced)
      expect(result.success).toBe(false);
      expect(result.message).toContain('Similar title found');
      expect((result.data as { existingTitle: string }).existingTitle).toBe('API');
    });

    it('should detect typos in 3-4 character titles', async () => {
      // GIVEN: titles with 3-4 characters
      await addInsight('Test', ['testing'], 'Test content');
      await addInsight('Code', ['coding'], 'Code content');

      // WHEN: adding titles with typos (distance < 3)
      const result1 = await addInsight('Fest', ['testing'], 'Fest content'); // distance("Test", "Fest") = 1
      const result2 = await addInsight('Cods', ['coding'], 'Cods content'); // distance("Code", "Cods") = 1

      // THEN: should reject both as duplicates
      expect(result1.success).toBe(false);
      expect(result1.message).toContain('Similar title found');
      expect(result2.success).toBe(false);
      expect(result2.message).toContain('Similar title found');
    });
  });

  describe('Feature 3: Search Insights', () => {
    it('should find insights with exact title match', async () => {
      // GIVEN: insights with different titles
      await addInsight(uniqueTitle('TypeScript Tutorial'), ['typescript'], 'Learn TypeScript');
      await addInsight(uniqueTitle('JavaScript Guide'), ['javascript'], 'Learn JavaScript');
      await addInsight(uniqueTitle('React Basics'), ['react'], 'React fundamentals');

      // WHEN: searching for exact title match
      const result = await searchInsights('TypeScript Tutorial');

      // THEN: should return the exact match first
      expect(result.success).toBe(true);
      const insights = result.data as Array<{ title: string }>;
      expect(insights.length).toBeGreaterThan(0);
      expect(insights[0].title).toContain('TypeScript Tutorial');
    });

    it('should search case-insensitively', async () => {
      // GIVEN: insight with mixed case title
      await addInsight(uniqueTitle('TypeScript Guide'), ['typescript'], 'TypeScript content');

      // WHEN: searching with lowercase
      const result = await searchInsights('typescript');

      // THEN: should find the insight
      expect(result.success).toBe(true);
      const insights = result.data as Array<{ title: string }>;
      expect(insights.length).toBeGreaterThan(0);
    });

    it('should search in content and tags', async () => {
      // GIVEN: insights with query in different fields
      await addInsight(uniqueTitle('Guide'), ['typescript', 'tutorial'], 'JavaScript content');
      await addInsight(uniqueTitle('Reference'), ['reference'], 'TypeScript is great');
      await addInsight(uniqueTitle('TypeScript Basics'), ['basics'], 'Learn the basics');

      // WHEN: searching for "typescript"
      const result = await searchInsights('typescript');
      const insights = result.data as Array<{ title: string; tags: string[]; contentPreview?: string }>;

      // THEN: should find insights where query appears in title, tags, or content
      expect(result.success).toBe(true);
      expect(insights.length).toBeGreaterThan(0);

      // All results should have "typescript" in title, tags, or content
      for (const insight of insights) {
        const hasInTitle = insight.title.toLowerCase().includes('typescript');
        const hasInTags = insight.tags.some(tag => tag.includes('typescript'));
        const hasInContent = insight.contentPreview?.toLowerCase().includes('typescript');
        expect(hasInTitle || hasInTags || hasInContent).toBe(true);
      }
    });

    it('should rank by score correctly', async () => {
      // GIVEN: insights with different matching characteristics
      const result1 = await addInsight(uniqueTitle('typescript'), ['guide'], 'A guide'); // Exact title match
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('TypeScript Guide'), ['typescript'], 'Content'); // Partial title + tag
      const id2 = (result2.data as { id: string }).id;

      const result3 = await addInsight(uniqueTitle('Guide'), ['guide'], 'Learn typescript here'); // Content only
      const id3 = (result3.data as { id: string }).id;

      // Mark first one as helpful to boost score
      await markHelpful(id1);
      await markHelpful(id1);

      // WHEN: searching for "typescript"
      const result = await searchInsights('typescript');
      const insights = result.data as Array<{ id: string }>;

      // THEN: should rank by score (exact match + helpful should be first)
      expect(result.success).toBe(true);
      expect(insights.length).toBeGreaterThan(0);
      expect(insights[0].id).toBe(id1); // Exact title match + 2 helpful
    });

    it('should respect limit parameter', async () => {
      // GIVEN: many insights with matching content
      for (let i = 0; i < 10; i++) {
        await addInsight(uniqueTitle(`Guide ${i}`), ['typescript'], `TypeScript guide ${i}`);
      }

      // WHEN: searching with limit = 3
      const result = await searchInsights('typescript', 3);
      const insights = result.data as Array<unknown>;

      // THEN: should only return 3 results
      expect(result.success).toBe(true);
      expect(insights).toHaveLength(3);
    });
  });

  describe('Feature 4: delete_insight', () => {
    it('should successfully delete an existing insight', async () => {
      // GIVEN: an existing insight
      const addResult = await addInsight(uniqueTitle('To Delete'), ['test'], 'Content to delete');
      const id = (addResult.data as { id: string }).id;

      // Verify it exists
      const beforeList = await listIndex();
      expect((beforeList.data as Array<unknown>).length).toBeGreaterThan(0);

      // WHEN: deleting the insight
      const result = await deleteInsight(id);

      // THEN: should succeed
      expect(result.success).toBe(true);
      expect(result.message).toBe(`Deleted ${id}`);

      // AND: insight should no longer exist
      const detailResult = await getDetail(id);
      expect(detailResult.success).toBe(false);
    });

    it('should fail when insight does not exist', async () => {
      // GIVEN: non-existent ID
      const fakeId = 'ace-999999';

      // WHEN: trying to delete
      const result = await deleteInsight(fakeId);

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toBe('Insight not found');
    });

    it('should not affect other insights when deleting', async () => {
      // GIVEN: multiple insights
      const result1 = await addInsight(uniqueTitle('Keep 1'), ['keep'], 'Content 1');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('Delete Me'), ['delete'], 'Content 2');
      const id2 = (result2.data as { id: string }).id;

      const result3 = await addInsight(uniqueTitle('Keep 2'), ['keep'], 'Content 3');
      const id3 = (result3.data as { id: string }).id;

      // WHEN: deleting the middle insight
      await deleteInsight(id2);

      // THEN: other insights should still exist
      const detail1 = await getDetail(id1);
      expect(detail1.success).toBe(true);

      const detail3 = await getDetail(id3);
      expect(detail3.success).toBe(true);

      // AND: deleted insight should not exist
      const detail2 = await getDetail(id2);
      expect(detail2.success).toBe(false);
    });
  });

  describe('Feature 5: export_memory', () => {
    it('should export memory as JSON by default', async () => {
      // GIVEN: some insights (using very different titles to avoid similarity detection)
      await addInsight(uniqueTitle('Alpha Export JSON'), ['export'], 'Content 1');
      await addInsight(uniqueTitle('Beta Export JSON'), ['export'], 'Content 2');

      // WHEN: exporting as JSON
      const result = await exportMemory();

      // THEN: should succeed and return valid JSON
      expect(result.success).toBe(true);
      expect(result.message).toContain('2 insights as json');

      const exportData = result.data as { data: string; count: number };
      expect(exportData.count).toBe(2);
      expect(() => JSON.parse(exportData.data)).not.toThrow();

      const parsed = JSON.parse(exportData.data);
      expect(parsed.insights).toHaveLength(2);
    });

    it('should export memory as Markdown', async () => {
      // GIVEN: an insight
      await addInsight(uniqueTitle('Markdown Export'), ['markdown', 'test'], 'Test content for markdown');

      // WHEN: exporting as markdown
      const result = await exportMemory('markdown');

      // THEN: should succeed and contain markdown formatting
      expect(result.success).toBe(true);
      expect(result.message).toContain('as markdown');

      const exportData = result.data as { data: string; count: number };
      expect(exportData.data).toContain('# Learning Memory Export');
      expect(exportData.data).toContain('**Tags:**');
      expect(exportData.data).toContain('### Content');
    });

    it('should handle empty memory', async () => {
      // GIVEN: empty memory (fresh start)
      // WHEN: exporting
      const result = await exportMemory('json');

      // THEN: should succeed with 0 insights
      expect(result.success).toBe(true);
      expect(result.message).toContain('0 insights');

      const exportData = result.data as { data: string; count: number };
      expect(exportData.count).toBe(0);
    });

    it('should include sourceUrl in export when present', async () => {
      // GIVEN: insight with sourceUrl
      await addInsight(
        uniqueTitle('With Source'),
        ['source'],
        'Content with source',
        false,
        'https://example.com/source'
      );

      // WHEN: exporting as markdown
      const result = await exportMemory('markdown');
      const exportData = result.data as { data: string; count: number };

      // THEN: should include source URL
      expect(exportData.data).toContain('**Source:** https://example.com/source');
    });
  });

  describe('Feature 6: trust_score', () => {
    it('should calculate trust score as (helpful - harmful * 2) / (helpful + harmful + 1)', async () => {
      // GIVEN: an insight with specific feedback counts
      const result = await addInsight(uniqueTitle('Trust Test'), ['trust'], 'Content');
      const id = (result.data as { id: string }).id;

      // Mark helpful 3 times, harmful 1 time
      await markHelpful(id);
      await markHelpful(id);
      await markHelpful(id);
      await markHarmful(id);

      // WHEN: listing insights
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ id: string; trustScore: number }>).find(
        i => i.id === id
      );

      // THEN: trust score should be (3 - 1*2) / (3 + 1 + 1) = 1/5 = 0.2
      expect(insight).toBeDefined();
      expect(insight!.trustScore).toBe(0.2);
    });

    it('should add warning for negative trust score', async () => {
      // GIVEN: an insight with more harmful than helpful
      const result = await addInsight(uniqueTitle('Low Trust'), ['trust'], 'Content');
      const id = (result.data as { id: string }).id;

      // Mark harmful 2 times (trust = (0 - 2*2) / (0 + 2 + 1) = -4/3 = -1.33)
      await markHarmful(id);
      await markHarmful(id);

      // WHEN: listing insights
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ id: string; trustScore: number; warning?: string }>).find(
        i => i.id === id
      );

      // THEN: should have negative trust score and warning
      expect(insight).toBeDefined();
      expect(insight!.trustScore).toBeLessThan(0);
      expect(insight!.warning).toBe('Low trust score');
    });

    it('should start with trust score of 0 for new insights', async () => {
      // GIVEN: a new insight with no feedback
      const result = await addInsight(uniqueTitle('New Insight'), ['new'], 'Content');
      const id = (result.data as { id: string }).id;

      // WHEN: listing insights
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ id: string; trustScore: number }>).find(
        i => i.id === id
      );

      // THEN: trust score should be 0 ((0 - 0*2) / (0 + 0 + 1) = 0)
      expect(insight).toBeDefined();
      expect(insight!.trustScore).toBe(0);
    });
  });

  describe('Feature 7: sourceUrl', () => {
    it('should save and retrieve sourceUrl', async () => {
      // GIVEN: insight with sourceUrl
      const sourceUrl = 'https://docs.example.com/api';
      const result = await addInsight(
        uniqueTitle('With URL'),
        ['source'],
        'Content',
        false,
        sourceUrl
      );
      const id = (result.data as { id: string }).id;

      // WHEN: getting detail
      const detailResult = await getDetail(id);
      const insight = detailResult.data as { sourceUrl?: string };

      // THEN: should have sourceUrl
      expect(insight.sourceUrl).toBe(sourceUrl);
    });

    it('should include sourceUrl in list_index', async () => {
      // GIVEN: insight with sourceUrl
      const sourceUrl = 'https://example.com/article';
      const result = await addInsight(
        uniqueTitle('Listed URL'),
        ['list'],
        'Content',
        false,
        sourceUrl
      );
      const id = (result.data as { id: string }).id;

      // WHEN: listing insights
      const listResult = await listIndex();
      const insight = (listResult.data as Array<{ id: string; sourceUrl?: string }>).find(
        i => i.id === id
      );

      // THEN: should include sourceUrl
      expect(insight).toBeDefined();
      expect(insight!.sourceUrl).toBe(sourceUrl);
    });

    it('should include sourceUrl in search results', async () => {
      // GIVEN: insight with sourceUrl
      const sourceUrl = 'https://search.example.com/result';
      await addInsight(
        uniqueTitle('Searchable URL'),
        ['search'],
        'Unique searchable content',
        false,
        sourceUrl
      );

      // WHEN: searching for the insight
      const searchResult = await searchInsights('searchable');
      const insights = searchResult.data as Array<{ title: string; sourceUrl?: string }>;

      // THEN: should include sourceUrl in results
      expect(insights.length).toBeGreaterThan(0);
      const insight = insights.find(i => i.title.includes('Searchable URL'));
      expect(insight).toBeDefined();
      expect(insight!.sourceUrl).toBe(sourceUrl);
    });

    it('should allow undefined sourceUrl', async () => {
      // GIVEN: insight without sourceUrl
      const result = await addInsight(uniqueTitle('No URL'), ['none'], 'Content');
      const id = (result.data as { id: string }).id;

      // WHEN: getting detail
      const detailResult = await getDetail(id);
      const insight = detailResult.data as { sourceUrl?: string };

      // THEN: sourceUrl should be undefined
      expect(insight.sourceUrl).toBeUndefined();
    });

    it('should reject sourceUrl exceeding max length', async () => {
      // GIVEN: sourceUrl exceeding SOURCE_URL_MAX (2000)
      const longUrl = 'https://example.com/' + 'a'.repeat(2000);
      const result = await addInsight(
        uniqueTitle('Long URL'),
        ['long'],
        'Content',
        false,
        longUrl
      );

      // THEN: should fail
      expect(result.success).toBe(false);
      expect(result.message).toContain('Source URL exceeds');
    });

    it('should update sourceUrl when overwriting', async () => {
      // GIVEN: insight with sourceUrl
      const originalUrl = 'https://original.example.com';
      const result1 = await addInsight('URL Update Test', ['update'], 'Original', false, originalUrl);
      const id = (result1.data as { id: string }).id;

      // WHEN: overwriting with new sourceUrl
      const newUrl = 'https://updated.example.com';
      await addInsight('URL Update Test', ['updated'], 'Updated content', true, newUrl);

      // THEN: should have updated sourceUrl
      const detailResult = await getDetail(id);
      const insight = detailResult.data as { sourceUrl?: string };
      expect(insight.sourceUrl).toBe(newUrl);
    });
  });

  describe('Feature 8: decay_factor in search', () => {
    it('should rank recently used insights higher than old ones', async () => {
      // This test is difficult to do precisely because we can't easily manipulate lastUsed
      // But we can verify the decay logic is applied by checking search results exist
      // GIVEN: insights with different usage patterns (using very different titles)
      const result1 = await addInsight(uniqueTitle('Alpha Decay Check'), ['decaytest'], 'Decay content alpha');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('Beta Decay Check'), ['decaytest'], 'Decay content beta');
      const id2 = (result2.data as { id: string }).id;

      // Access first one to update its lastUsed
      await getDetail(id1);

      // WHEN: searching
      const searchResult = await searchInsights('decaytest');
      const insights = searchResult.data as Array<{ id: string }>;

      // THEN: should return results (decay factor is applied internally)
      expect(insights.length).toBe(2);
      // The more recently accessed one should be ranked higher
      expect(insights[0].id).toBe(id1);
    });
  });

  describe('Integration: Cross-feature scenarios', () => {
    it('should not include deleted insight in export', async () => {
      // GIVEN: multiple insights
      const result1 = await addInsight(uniqueTitle('Export Keep'), ['export'], 'Keep content');
      const id1 = (result1.data as { id: string }).id;

      const result2 = await addInsight(uniqueTitle('Export Delete'), ['export'], 'Delete content');
      const id2 = (result2.data as { id: string }).id;

      // WHEN: deleting one insight
      await deleteInsight(id2);

      // AND: exporting memory
      const exportResult = await exportMemory('json');
      const exportData = exportResult.data as { data: string; count: number };
      const parsed = JSON.parse(exportData.data);

      // THEN: export should only contain the remaining insight
      expect(exportData.count).toBe(1);
      expect(parsed.insights).toHaveLength(1);
      expect(parsed.insights[0].id).toBe(id1);
    });

    it('should show warning in search results for harmful insights', async () => {
      // GIVEN: an insight marked harmful multiple times
      const result = await addInsight(uniqueTitle('Harmful Search Test'), ['harmful'], 'Searchable harmful content');
      const id = (result.data as { id: string }).id;

      // Mark harmful 3 times to make trustScore negative
      await markHarmful(id);
      await markHarmful(id);
      await markHarmful(id);

      // WHEN: searching for the insight
      const searchResult = await searchInsights('harmful');
      const insights = searchResult.data as Array<{ id: string; trustScore: number; warning?: string }>;

      // THEN: should have negative trustScore and warning
      const insight = insights.find(i => i.id === id);
      expect(insight).toBeDefined();
      expect(insight!.trustScore).toBeLessThan(0);
      expect(insight!.warning).toBe('Low trust score');
    });

    it('should show sourceUrl in list_index after adding with sourceUrl', async () => {
      // GIVEN: adding insight with sourceUrl
      const sourceUrl = 'https://integration-test.example.com';
      const result = await addInsight(
        uniqueTitle('Source In List'),
        ['integration'],
        'Content with source',
        false,
        sourceUrl
      );
      const id = (result.data as { id: string }).id;

      // WHEN: listing insights
      const listResult = await listIndex();
      const insights = listResult.data as Array<{ id: string; sourceUrl?: string }>;

      // THEN: sourceUrl should be present in list
      const insight = insights.find(i => i.id === id);
      expect(insight).toBeDefined();
      expect(insight!.sourceUrl).toBe(sourceUrl);
    });
  });

  describe('Edge Cases', () => {
    it('should handle double delete gracefully', async () => {
      // GIVEN: an insight that gets deleted
      const result = await addInsight(uniqueTitle('Double Delete'), ['edge'], 'Content');
      const id = (result.data as { id: string }).id;

      // WHEN: deleting twice
      const firstDelete = await deleteInsight(id);
      const secondDelete = await deleteInsight(id);

      // THEN: first should succeed, second should fail
      expect(firstDelete.success).toBe(true);
      expect(secondDelete.success).toBe(false);
      expect(secondDelete.message).toBe('Insight not found');
    });

    it('should handle trustScore with zero feedback without division error', async () => {
      // GIVEN: a new insight with no feedback
      const result = await addInsight(uniqueTitle('Zero Feedback'), ['edge'], 'Content');
      const id = (result.data as { id: string }).id;

      // WHEN: listing insights
      const listResult = await listIndex();
      const insights = listResult.data as Array<{ id: string; trustScore: number }>;

      // THEN: trustScore should be 0 (not NaN or error)
      const insight = insights.find(i => i.id === id);
      expect(insight).toBeDefined();
      expect(insight!.trustScore).toBe(0);
      expect(Number.isFinite(insight!.trustScore)).toBe(true);
    });

    it('should reject sourceUrl exactly at limit + 1', async () => {
      // GIVEN: sourceUrl exactly at LIMITS.SOURCE_URL_MAX + 1
      const longUrl = 'https://example.com/' + 'x'.repeat(2000 - 20 + 1); // 2001 chars total

      // WHEN: adding insight with too long URL
      const result = await addInsight(
        uniqueTitle('URL Too Long'),
        ['edge'],
        'Content',
        false,
        longUrl
      );

      // THEN: should fail validation
      expect(result.success).toBe(false);
      expect(result.message).toContain('Source URL exceeds');
    });

    it('should accept sourceUrl exactly at limit', async () => {
      // GIVEN: sourceUrl exactly at LIMITS.SOURCE_URL_MAX
      const exactUrl = 'https://example.com/' + 'x'.repeat(2000 - 20); // 2000 chars total

      // WHEN: adding insight with URL at exact limit
      const result = await addInsight(
        uniqueTitle('URL At Limit'),
        ['edge'],
        'Content',
        false,
        exactUrl
      );

      // THEN: should succeed
      expect(result.success).toBe(true);
    });
  });
});
