/**
 * File storage with atomic writes
 */

import { promises as fs } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import type { Memory } from './types.js';
import { log } from './logger.js';

export function getMemoryPath(): string {
  const xdgDataHome = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  const aceDir = join(xdgDataHome, 'ace-flash-memory');
  return join(aceDir, 'memory.json');
}

function isValidInsight(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) return false;
  const obj = data as Record<string, unknown>;

  const hasRequiredFields =
    typeof obj.id === 'string' &&
    typeof obj.title === 'string' &&
    Array.isArray(obj.tags) &&
    obj.tags.every((tag: unknown) => typeof tag === 'string') &&
    typeof obj.content === 'string' &&
    typeof obj.helpful === 'number' &&
    typeof obj.harmful === 'number' &&
    typeof obj.created === 'string' &&
    typeof obj.lastUsed === 'string';

  if (!hasRequiredFields) return false;

  // sourceUrl is optional, but if present must be a string
  if (obj.sourceUrl !== undefined && typeof obj.sourceUrl !== 'string') {
    return false;
  }

  return true;
}

function isValidMemory(data: unknown): data is Memory {
  if (typeof data !== 'object' || data === null) return false;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.insights)) return false;

  // Validate each insight in the array
  return obj.insights.every(isValidInsight);
}

async function createBackupAndReturnEmpty(memoryPath: string, reason: string): Promise<Memory> {
  log.error(reason);
  // Use ISO timestamp format (matching documentation examples)
  // Replace colons and dots with hyphens for filesystem compatibility
  const isoTimestamp = new Date().toISOString().replace(/:/g, '-').replace(/\./g, '-');
  const randomSuffix = Math.random().toString(36).slice(2, 11);
  const backupPath = `${memoryPath}.corrupt.${isoTimestamp}.${randomSuffix}`;
  try {
    await fs.rename(memoryPath, backupPath);
    log.info(`Corrupted file backed up to: ${backupPath}`);
  } catch (backupError) {
    log.error('Failed to create backup:', backupError);
    // Even if backup fails, we still return empty memory to allow recovery
  }
  return { insights: [] };
}

export async function loadMemory(): Promise<Memory> {
  const memoryPath = getMemoryPath();

  try {
    const data = await fs.readFile(memoryPath, 'utf-8');
    const parsed = JSON.parse(data);

    if (!isValidMemory(parsed)) {
      return await createBackupAndReturnEmpty(
        memoryPath,
        'Memory file has invalid structure, creating backup and starting fresh'
      );
    }

    return parsed;
  } catch (error) {
    const nodeError = error as NodeJS.ErrnoException;

    if (nodeError.code === 'ENOENT') {
      log.info('Memory file not found, creating new one');
      return { insights: [] };
    }

    // Handle corrupted JSON (SyntaxError from JSON.parse)
    if (error instanceof SyntaxError) {
      return await createBackupAndReturnEmpty(
        memoryPath,
        'Memory file is corrupted (invalid JSON), creating backup and starting fresh'
      );
    }

    throw error;
  }
}

export async function saveMemory(memory: Memory): Promise<void> {
  const memoryPath = getMemoryPath();
  const xdgDataHome = process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  const memoryDir = join(xdgDataHome, 'ace-flash-memory');
  // Use unique temp file: process.pid + random suffix to avoid collisions
  const tmpPath = `${memoryPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 11)}`;

  // Ensure directory exists
  await fs.mkdir(memoryDir, { recursive: true });

  // Atomic write: write to unique .tmp then rename
  await fs.writeFile(tmpPath, JSON.stringify(memory, null, 2), 'utf-8');
  await fs.rename(tmpPath, memoryPath);

  log.info('Memory saved successfully');
}
