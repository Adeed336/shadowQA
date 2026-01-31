/**
 * Path utilities
 */

import * as path from 'node:path';
import * as fs from 'node:fs';
import { v4 as uuidv4 } from 'uuid';

/**
 * Generate a unique run ID
 */
export function generateRunId(): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
  const shortUuid = uuidv4().substring(0, 8);
  return `${timestamp}_${shortUuid}`;
}

/**
 * Create a run-specific artifact directory
 */
export function createRunArtifactDir(artifactsDir: string, runId: string): string {
  const runDir = path.join(artifactsDir, runId);
  if (!fs.existsSync(runDir)) {
    fs.mkdirSync(runDir, { recursive: true });
  }
  return runDir;
}

/**
 * Ensure a directory exists
 */
export function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Get relative path for display
 */
export function getDisplayPath(absolutePath: string, basePath?: string): string {
  if (basePath) {
    return path.relative(basePath, absolutePath);
  }
  return path.relative(process.cwd(), absolutePath);
}

/**
 * Write JSON file
 */
export function writeJsonFile(filePath: string, data: unknown): void {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

/**
 * Read JSON file
 */
export function readJsonFile<T>(filePath: string): T {
  const content = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(content) as T;
}
