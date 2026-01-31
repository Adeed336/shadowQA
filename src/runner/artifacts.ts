/**
 * Artifact collection and management
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page, BrowserContext } from 'playwright';
import { createRunArtifactDir, writeJsonFile } from '../utils/paths.js';
import { logger } from '../utils/logger.js';
import type { TestPlan, FailureSummary } from '../llm/schemas.js';
import type { CollectedEvidence } from './invariants.js';

/**
 * Artifact paths for a run
 */
export interface ArtifactPaths {
  runDir: string;
  tracePath: string;
  screenshotPath: string;
  testPlanPath: string;
  evidencePath: string;
  failureSummaryPath: string;
  runSummaryPath: string;
}

/**
 * Run summary
 */
export interface RunSummary {
  runId: string;
  missionName: string;
  baseUrl: string;
  startTime: string;
  endTime: string;
  duration: number;
  status: 'passed' | 'failed';
  stepsCompleted: number;
  totalSteps: number;
  failedAt?: number;
  failureMessage?: string;
  violations: number;
  artifactPaths: Partial<ArtifactPaths>;
}

/**
 * Initialize artifact paths for a run
 */
export function initArtifactPaths(artifactsDir: string, runId: string): ArtifactPaths {
  const runDir = createRunArtifactDir(artifactsDir, runId);
  
  return {
    runDir,
    tracePath: path.join(runDir, 'trace.zip'),
    screenshotPath: path.join(runDir, 'failure-screenshot.png'),
    testPlanPath: path.join(runDir, 'test-plan.json'),
    evidencePath: path.join(runDir, 'evidence.json'),
    failureSummaryPath: path.join(runDir, 'failure-summary.json'),
    runSummaryPath: path.join(runDir, 'run-summary.json'),
  };
}

/**
 * Save test plan artifact
 */
export function saveTestPlan(paths: ArtifactPaths, testPlan: TestPlan): void {
  writeJsonFile(paths.testPlanPath, testPlan);
  logger.debug(`Test plan saved: ${paths.testPlanPath}`);
}

/**
 * Save evidence artifact
 */
export function saveEvidence(paths: ArtifactPaths, evidence: CollectedEvidence): void {
  writeJsonFile(paths.evidencePath, evidence);
  logger.debug(`Evidence saved: ${paths.evidencePath}`);
}

/**
 * Save failure summary artifact
 */
export function saveFailureSummary(paths: ArtifactPaths, summary: FailureSummary): void {
  writeJsonFile(paths.failureSummaryPath, summary);
  logger.debug(`Failure summary saved: ${paths.failureSummaryPath}`);
}

/**
 * Save run summary artifact
 */
export function saveRunSummary(paths: ArtifactPaths, summary: RunSummary): void {
  writeJsonFile(paths.runSummaryPath, summary);
  logger.debug(`Run summary saved: ${paths.runSummaryPath}`);
}

/**
 * Capture screenshot on failure
 */
export async function captureScreenshot(
  page: Page,
  paths: ArtifactPaths
): Promise<string | undefined> {
  try {
    await page.screenshot({ 
      path: paths.screenshotPath, 
      fullPage: true 
    });
    logger.debug(`Screenshot captured: ${paths.screenshotPath}`);
    return paths.screenshotPath;
  } catch (error) {
    logger.warn(`Failed to capture screenshot: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return undefined;
  }
}

/**
 * Save trace from context
 */
export async function saveTrace(
  context: BrowserContext,
  paths: ArtifactPaths
): Promise<string | undefined> {
  try {
    await context.tracing.stop({ path: paths.tracePath });
    logger.debug(`Trace saved: ${paths.tracePath}`);
    return paths.tracePath;
  } catch (error) {
    logger.warn(`Failed to save trace: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return undefined;
  }
}

/**
 * List artifacts in a run directory
 */
export function listArtifacts(runDir: string): string[] {
  if (!fs.existsSync(runDir)) {
    return [];
  }
  return fs.readdirSync(runDir).map(f => path.join(runDir, f));
}

/**
 * Clean up old artifacts (keep last N runs)
 */
export function cleanupOldArtifacts(artifactsDir: string, keepLast: number = 10): void {
  if (!fs.existsSync(artifactsDir)) {
    return;
  }
  
  const runs = fs.readdirSync(artifactsDir)
    .map(name => ({
      name,
      path: path.join(artifactsDir, name),
      time: fs.statSync(path.join(artifactsDir, name)).mtime.getTime(),
    }))
    .filter(r => fs.statSync(r.path).isDirectory())
    .sort((a, b) => b.time - a.time);
  
  const toDelete = runs.slice(keepLast);
  
  for (const run of toDelete) {
    try {
      fs.rmSync(run.path, { recursive: true });
      logger.debug(`Cleaned up old artifacts: ${run.name}`);
    } catch {
      // Ignore cleanup errors
    }
  }
}
