/**
 * Run command - executes a mission against a target application
 */

import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfig } from '../../config/loader.js';
import type { RunOptions } from '../../config/types.js';
import { validateBaseUrl, warnIfProduction } from '../../security/allowlist.js';
import { executeRun } from '../../runner/playwright-runner.js';
import { createLinearIssue, isLinearConfigured } from '../../integrations/linear.js';
import { logger } from '../../utils/logger.js';

/**
 * Execute the run command
 */
export async function executeRunCommand(options: RunOptions): Promise<boolean> {
  logger.section('ShadowQA Test Run');
  logger.divider();
  
  // Resolve paths
  const repoPath = path.resolve(options.repo);
  
  logger.info(`Target repo: ${repoPath}`);
  logger.info(`Base URL: ${options.baseUrl}`);
  logger.info(`Mission: ${options.mission}`);
  if (options.configDir) {
    logger.info(`Config directory: ${path.resolve(options.configDir)}`);
  }
  logger.divider();
  
  // Validate base URL
  logger.info('Validating base URL...');
  const urlValidation = validateBaseUrl(options.baseUrl);
  if (!urlValidation.valid) {
    logger.error(`Base URL validation failed: ${urlValidation.error}`);
    return false;
  }
  warnIfProduction(options.baseUrl);
  logger.success('Base URL validated');
  
  // Load configuration
  logger.info('Loading configuration...');
  let config;
  try {
    config = loadConfig(options);
    logger.success('Configuration loaded');
  } catch (error) {
    logger.error(`Failed to load configuration: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
  
  logger.info(`Mission: ${config.mission.name}`);
  logger.info(`Steps: ${config.mission.steps.length}`);
  logger.info(`Artifacts directory: ${config.artifactsDir}`);
  logger.divider();
  
  // Execute the run
  let result;
  try {
    result = await executeRun(config, options.baseUrl);
  } catch (error) {
    logger.error(`Run execution failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    return false;
  }
  
  logger.divider();
  
  // Handle failure - create Linear issue if configured
  if (!result.success && result.failureSummary) {
    logger.section('Post-Run Actions');
    
    if (isLinearConfigured()) {
      const issueResult = await createLinearIssue(result.failureSummary, result.summary);
      if (issueResult.success) {
        logger.success(`Linear issue created: ${issueResult.issueId}`);
        if (issueResult.issueUrl) {
          logger.info(`Issue URL: ${issueResult.issueUrl}`);
        }
      }
    } else {
      logger.info('Linear not configured; skipping ticket creation.');
    }
    
    logger.divider();
  }
  
  // Final summary
  logger.section('Final Results');
  
  if (result.success) {
    console.log(chalk.green.bold('\n  ✓ RUN PASSED\n'));
    logger.info(`All ${result.summary.totalSteps} steps completed successfully`);
  } else {
    console.log(chalk.red.bold('\n  ✗ RUN FAILED\n'));
    
    if (result.failureSummary) {
      logger.info(`Title: ${result.failureSummary.title}`);
      logger.info(`Category: ${result.failureSummary.category}`);
      logger.info(`Severity: ${result.failureSummary.severity}`);
      logger.info(`Suspected cause: ${result.failureSummary.suspectedCause}`);
    }
    
    logger.info(`Steps completed: ${result.summary.stepsCompleted}/${result.summary.totalSteps}`);
    if (result.summary.failedAt) {
      logger.info(`Failed at step: ${result.summary.failedAt}`);
    }
  }
  
  logger.divider();
  logger.info(`Run ID: ${result.runId}`);
  logger.info(`Duration: ${result.summary.duration}ms`);
  logger.info(`Artifacts: ${result.artifactPaths.runDir}`);
  
  // List artifact files
  const artifactFiles = [
    result.artifactPaths.testPlanPath && 'test-plan.json',
    result.artifactPaths.evidencePath && 'evidence.json',
    result.artifactPaths.runSummaryPath && 'run-summary.json',
    result.summary.artifactPaths?.tracePath && 'trace.zip',
    result.summary.artifactPaths?.screenshotPath && 'failure-screenshot.png',
    result.summary.artifactPaths?.failureSummaryPath && 'failure-summary.json',
  ].filter(Boolean);
  
  if (artifactFiles.length > 0) {
    logger.info('Artifact files:');
    for (const file of artifactFiles) {
      console.log(`  - ${file}`);
    }
  }
  
  return result.success;
}
