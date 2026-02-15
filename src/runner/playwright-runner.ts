/**
 * Main Playwright runner - orchestrates test execution
 */

import { chromium, Browser, BrowserContext, Page } from 'playwright';
import type { ResolvedConfig } from '../config/types.js';
import type { TestPlan, TestStep, FailureSummary } from '../llm/schemas.js';
import { generateTestPlan } from '../llm/planner.js';
import { analyzeFailure, RunEvidence } from '../llm/analyzer.js';
import { executeStep, ActionResult } from './actions.js';
import { InvariantMonitor, CollectedEvidence } from './invariants.js';
import { 
  initArtifactPaths, 
  saveTestPlan, 
  saveEvidence, 
  saveFailureSummary,
  saveRunSummary,
  captureScreenshot,
  saveTrace,
  ArtifactPaths,
  RunSummary,
} from './artifacts.js';
import { generateRunId } from '../utils/paths.js';
import { logger } from '../utils/logger.js';

/**
 * Run result
 */
export interface RunResult {
  success: boolean;
  runId: string;
  summary: RunSummary;
  testPlan: TestPlan;
  evidence: CollectedEvidence;
  failureSummary?: FailureSummary;
  artifactPaths: ArtifactPaths;
}

/**
 * Step execution tracking
 */
interface StepExecution {
  step: TestStep;
  result: ActionResult;
  status: 'success' | 'failed';
}

/**
 * Execute the full test run
 */
export async function executeRun(
  config: ResolvedConfig,
  baseUrl: string
): Promise<RunResult> {
  const runId = generateRunId();
  const startTime = new Date();
  const artifactPaths = initArtifactPaths(config.artifactsDir, runId);
  
  logger.section(`Starting Run: ${runId}`);
  logger.info(`Mission: ${config.mission.name}`);
  logger.info(`Base URL: ${baseUrl}`);
  logger.info(`Artifacts: ${artifactPaths.runDir}`);
  logger.divider();
  
  // Generate test plan
  logger.info('Generating test plan...');
  const { plan: testPlan, usedLLM: planUsedLLM } = await generateTestPlan(
    config.mission,
    config.appmap
  );
  
  if (planUsedLLM) {
    logger.success('Test plan generated with LLM');
  } else {
    logger.info('Test plan generated (fallback mode)');
  }
  
  // Save test plan
  saveTestPlan(artifactPaths, testPlan);
  
  // Initialize browser
  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  let page: Page | null = null;
  let monitor: InvariantMonitor | null = null;
  
  const stepExecutions: StepExecution[] = [];
  let failedStep: TestStep | undefined;
  let failureMessage = '';
  let currentUrl = baseUrl;
  
  try {
    logger.info('Launching browser...');
    browser = await chromium.launch({ headless: true });
    context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: 'ShadowQA/1.0',
    });
    
    // Start tracing
    await context.tracing.start({
      screenshots: true,
      snapshots: true,
      sources: true,
    });
    
    page = await context.newPage();
    
    // Initialize invariant monitor
    monitor = new InvariantMonitor(
      page,
      testPlan.invariants,
      config.appmap.apiPatterns
    );
    await monitor.start();
    
    // Navigate to start route
    logger.info(`Navigating to start route: ${testPlan.startRoute}`);
    const startUrl = new URL(testPlan.startRoute, baseUrl).toString();
    await page.goto(startUrl, { waitUntil: 'domcontentloaded' });
    currentUrl = page.url();
    
    // Execute steps
    logger.divider();
    logger.section('Executing Steps');
    
    for (const step of testPlan.steps) {
      logger.step(step.stepNumber, testPlan.steps.length, `${step.action}: ${step.description}`);
      
      const result = await executeStep(page, step, baseUrl, config.appmap);
      currentUrl = page.url();
      
      const execution: StepExecution = {
        step,
        result,
        status: result.success ? 'success' : 'failed',
      };
      stepExecutions.push(execution);
      
      if (result.success) {
        logger.success(`Step ${step.stepNumber} completed (${result.duration}ms)`);
      } else {
        logger.error(`Step ${step.stepNumber} failed: ${result.error}`);
        failedStep = step;
        failureMessage = result.error || 'Step execution failed';
        break;
      }
      
      // Check for invariant violations after each step
      if (monitor.hasViolations()) {
        const violations = monitor.getViolations();
        const latestViolation = violations[violations.length - 1];
        if (latestViolation) {
          logger.error(`Invariant violation detected: ${latestViolation.message}`);
          failedStep = step;
          failureMessage = latestViolation.message;
          break;
        }
      }
      
      // Small delay between steps for stability
      await page.waitForTimeout(100);
    }
    
  } catch (error) {
    failureMessage = error instanceof Error ? error.message : 'Unknown error during execution';
    logger.error(`Execution error: ${failureMessage}`);
  }
  
  // Stop monitoring
  if (monitor) {
    monitor.stop();
  }
  
  // Collect evidence
  const evidence = monitor?.getEvidence() || {
    consoleErrors: [],
    networkErrors: [],
    exceptions: [],
    violations: [],
  };
  
  // Determine success
  const hasFailedStep = !!failedStep;
  const hasViolations = evidence.violations.length > 0;
  const allStepsPassed = stepExecutions.length === testPlan.steps.length && 
                         stepExecutions.every(e => e.status === 'success');
  const success = !hasFailedStep && !hasViolations && allStepsPassed;
  
  // Capture artifacts on failure
  let screenshotPath: string | undefined;
  let tracePath: string | undefined;
  
  if (!success && page && context) {
    logger.divider();
    logger.info('Capturing failure artifacts...');
    
    screenshotPath = await captureScreenshot(page, artifactPaths);
    tracePath = await saveTrace(context, artifactPaths);
  } else if (context) {
    // Save trace even on success
    tracePath = await saveTrace(context, artifactPaths);
  }
  
  // Close browser
  if (browser) {
    await browser.close();
  }
  
  // Save evidence
  saveEvidence(artifactPaths, evidence);
  
  // Generate failure summary if failed
  let failureSummary: FailureSummary | undefined;
  
  if (!success) {
    logger.divider();
    logger.info('Analyzing failure...');
    
    const runEvidence: RunEvidence = {
      consoleErrors: evidence.consoleErrors,
      networkErrors: evidence.networkErrors,
      exceptions: evidence.exceptions,
      screenshotPath,
      tracePath,
      completedSteps: stepExecutions.map(e => ({
        step: e.step,
        status: e.status,
      })),
      failedStep,
      failureMessage,
      url: currentUrl,
    };
    
    const { summary, usedLLM: analysisUsedLLM } = await analyzeFailure(runEvidence);
    failureSummary = summary;
    
    if (analysisUsedLLM) {
      logger.success('Failure analyzed with LLM');
    } else {
      logger.info('Failure analyzed (fallback mode)');
    }
    
    // Update evidence paths in summary
    if (screenshotPath) {
      const hasScreenshot = summary.evidence.some(e => e.type === 'screenshot');
      if (!hasScreenshot) {
        summary.evidence.push({
          type: 'screenshot',
          description: 'Screenshot at failure',
          path: screenshotPath,
          details: null,
        });
      }
    }
    if (tracePath) {
      const hasTrace = summary.evidence.some(e => e.type === 'trace');
      if (!hasTrace) {
        summary.evidence.push({
          type: 'trace',
          description: 'Playwright trace',
          path: tracePath,
          details: null,
        });
      }
    }
    
    saveFailureSummary(artifactPaths, failureSummary);
  }
  
  // Build run summary
  const endTime = new Date();
  const runSummary: RunSummary = {
    runId,
    missionName: config.mission.name,
    baseUrl,
    startTime: startTime.toISOString(),
    endTime: endTime.toISOString(),
    duration: endTime.getTime() - startTime.getTime(),
    status: success ? 'passed' : 'failed',
    stepsCompleted: stepExecutions.filter(e => e.status === 'success').length,
    totalSteps: testPlan.steps.length,
    failedAt: failedStep?.stepNumber,
    failureMessage: success ? undefined : failureMessage,
    violations: evidence.violations.length,
    artifactPaths: {
      runDir: artifactPaths.runDir,
      tracePath,
      screenshotPath,
      testPlanPath: artifactPaths.testPlanPath,
      evidencePath: artifactPaths.evidencePath,
      failureSummaryPath: success ? undefined : artifactPaths.failureSummaryPath,
    },
  };
  
  saveRunSummary(artifactPaths, runSummary);
  
  // Print summary
  logger.divider();
  logger.section('Run Summary');
  
  if (success) {
    logger.success(`Run PASSED - ${stepExecutions.length}/${testPlan.steps.length} steps completed`);
  } else {
    logger.error(`Run FAILED - ${stepExecutions.filter(e => e.status === 'success').length}/${testPlan.steps.length} steps completed`);
    if (failureSummary) {
      logger.info(`Failure: ${failureSummary.title}`);
      logger.info(`Category: ${failureSummary.category}`);
      logger.info(`Severity: ${failureSummary.severity}`);
    }
  }
  
  logger.info(`Duration: ${runSummary.duration}ms`);
  logger.info(`Artifacts: ${artifactPaths.runDir}`);
  
  return {
    success,
    runId,
    summary: runSummary,
    testPlan,
    evidence,
    failureSummary,
    artifactPaths,
  };
}
