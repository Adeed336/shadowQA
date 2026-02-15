/**
 * Failure analyzer - converts failure evidence to FailureSummary
 */

import { makeStructuredCompletion, isLLMAvailable } from "./client.js";
import {
  FailureSummaryJsonSchema,
  FailureSummary,
  ReproStep,
  EvidencePointer,
  FailureCategory,
  validateFailureSummary,
  TestStep,
} from "./schemas.js";
import { logger } from "../utils/logger.js";
import type {
  NetworkRequestSummary,
  ConsoleSummary,
} from "../security/redaction.js";

/**
 * Evidence collected during test run
 */
export interface RunEvidence {
  consoleErrors: ConsoleSummary[];
  networkErrors: NetworkRequestSummary[];
  exceptions: Array<{ message: string; stack?: string }>;
  screenshotPath?: string;
  tracePath?: string;
  completedSteps: Array<{ step: TestStep; status: "success" | "failed" }>;
  failedStep?: TestStep;
  failureMessage: string;
  url: string;
}

/**
 * System prompt for failure analysis
 */
const ANALYZER_SYSTEM_PROMPT = `You are a failure analyst for ShadowQA, an automated QA tool.

Your task is to analyze test run evidence and generate a structured failure summary suitable for creating a bug ticket.

Rules:
1. Create a concise, descriptive title (max 100 chars)
2. Categorize the failure appropriately
3. List minimal reproduction steps
4. Analyze the evidence to suggest the root cause
5. Point to relevant evidence (console, network, screenshots, trace)
6. Suggest severity based on impact (5xx = critical, UI issues = medium)
7. Suggest relevant labels

You must output valid JSON matching the provided schema. Do not emit code, only JSON.`;

/**
 * Generate user prompt for failure analysis
 */
function generateAnalyzerPrompt(evidence: RunEvidence): string {
  const completedStepsStr = evidence.completedSteps
    .map(
      (s, i) =>
        `${i + 1}. [${s.status}] ${s.step.action}: ${s.step.description}`,
    )
    .join("\n");

  const consoleStr =
    evidence.consoleErrors.length > 0
      ? evidence.consoleErrors.map((c) => `[${c.type}] ${c.message}`).join("\n")
      : "None";

  const networkStr =
    evidence.networkErrors.length > 0
      ? evidence.networkErrors
          .map((n) => `${n.method} ${n.url} -> ${n.status} ${n.statusText}`)
          .join("\n")
      : "None";

  const exceptionsStr =
    evidence.exceptions.length > 0
      ? evidence.exceptions.map((e) => e.message).join("\n")
      : "None";

  return `Analyze this test failure and generate a failure summary.

## Failure
Message: ${evidence.failureMessage}
URL at failure: ${evidence.url}

## Failed Step
${
  evidence.failedStep
    ? `Step ${evidence.failedStep.stepNumber}: ${evidence.failedStep.action} - ${evidence.failedStep.description}`
    : "Unknown step"
}

## Completed Steps
${completedStepsStr || "None"}

## Console Errors
${consoleStr}

## Network Errors (4xx/5xx)
${networkStr}

## Uncaught Exceptions
${exceptionsStr}

## Available Artifacts
${evidence.screenshotPath ? `- Screenshot: ${evidence.screenshotPath}` : ""}
${evidence.tracePath ? `- Trace: ${evidence.tracePath}` : ""}

Generate a failure summary for creating a bug ticket.`;
}

/**
 * Determine failure category from evidence
 */
function inferCategory(evidence: RunEvidence): FailureCategory {
  // Check for 5xx errors
  if (evidence.networkErrors.some((n) => n.status >= 500)) {
    return "network_5xx";
  }

  // Check for 4xx errors
  if (evidence.networkErrors.some((n) => n.status >= 400 && n.status < 500)) {
    return "network_4xx";
  }

  // Check for uncaught exceptions
  if (evidence.exceptions.length > 0) {
    return "uncaught_exception";
  }

  // Check failure message patterns
  const msg = evidence.failureMessage.toLowerCase();
  if (msg.includes("timeout")) return "timeout";
  if (msg.includes("not found") || msg.includes("not visible"))
    return "element_not_found";
  if (msg.includes("assert")) return "assertion_failed";
  if (msg.includes("navigation")) return "navigation_failed";
  if (msg.includes("spinner")) return "spinner_stuck";

  return "unknown";
}

/**
 * Fallback failure summary generation without LLM
 */
function generateFallbackSummary(evidence: RunEvidence): FailureSummary {
  const category = inferCategory(evidence);

  // Build title - strip newlines and keep it concise
  const cleanMessage = evidence.failureMessage.replace(/[\r\n]+/g, " ").trim();
  let title = cleanMessage.substring(0, 80);
  if (evidence.failedStep) {
    title = `${evidence.failedStep.action} failed: ${title}`.substring(0, 100);
  }

  // Build repro steps
  const reproSteps: ReproStep[] = evidence.completedSteps.map((s, i) => ({
    stepNumber: i + 1,
    action: s.step.action,
    description: s.step.description,
    result: s.status,
  }));

  if (evidence.failedStep) {
    reproSteps.push({
      stepNumber: reproSteps.length + 1,
      action: evidence.failedStep.action,
      description: evidence.failedStep.description,
      result: "failed",
    });
  }

  // Build evidence pointers
  const evidencePointers: EvidencePointer[] = [];

  if (evidence.screenshotPath) {
    evidencePointers.push({
      type: "screenshot",
      description: "Screenshot at failure",
      path: evidence.screenshotPath,
      details: null,
    });
  }

  if (evidence.tracePath) {
    evidencePointers.push({
      type: "trace",
      description: "Playwright trace",
      path: evidence.tracePath,
      details: null,
    });
  }

  if (evidence.consoleErrors.length > 0) {
    evidencePointers.push({
      type: "console",
      description: `${evidence.consoleErrors.length} console error(s)`,
      path: null,
      details: evidence.consoleErrors
        .map((c) => `[${c.type}] ${c.message}`)
        .join("\n"),
    });
  }

  if (evidence.networkErrors.length > 0) {
    evidencePointers.push({
      type: "network",
      description: `${evidence.networkErrors.length} network error(s)`,
      path: null,
      details: evidence.networkErrors
        .map((n) => `${n.method} ${n.url} -> ${n.status}`)
        .join("\n"),
    });
  }

  if (evidence.exceptions.length > 0) {
    evidencePointers.push({
      type: "exception",
      description: `${evidence.exceptions.length} uncaught exception(s)`,
      path: null,
      details: evidence.exceptions.map((e) => e.message).join("\n"),
    });
  }

  // Determine severity
  let severity: "critical" | "high" | "medium" | "low" = "medium";
  if (category === "network_5xx" || category === "uncaught_exception") {
    severity = "critical";
  } else if (category === "network_4xx") {
    severity = "high";
  }

  // Suspected cause
  let suspectedCause =
    "Unable to determine root cause without additional analysis.";
  if (category === "network_5xx") {
    const error = evidence.networkErrors.find((n) => n.status >= 500);
    suspectedCause = `Backend returned ${error?.status} error on ${error?.method} ${error?.url}`;
  } else if (category === "uncaught_exception") {
    suspectedCause = `Uncaught JavaScript exception: ${evidence.exceptions[0]?.message || "unknown"}`;
  } else if (category === "element_not_found") {
    suspectedCause = `Element not found or not visible. The selector may be incorrect or the element may not have rendered.`;
  } else if (category === "timeout") {
    suspectedCause = `Operation timed out. The page or element may be slow to respond.`;
  }

  return {
    title,
    category,
    failedAtStep: evidence.failedStep?.stepNumber ?? null,
    reproSteps,
    suspectedCause,
    evidence: evidencePointers,
    severity,
    suggestedLabels: [category, "shadowqa", "automated"],
  };
}

/**
 * Analyze failure evidence and generate a summary
 */
export async function analyzeFailure(
  evidence: RunEvidence,
): Promise<{ summary: FailureSummary; usedLLM: boolean }> {
  // If LLM is not available, use fallback
  if (!isLLMAvailable()) {
    logger.warn("LLM not available, using fallback failure analysis");
    return {
      summary: generateFallbackSummary(evidence),
      usedLLM: false,
    };
  }

  logger.info("Analyzing failure with LLM...");

  const result = await makeStructuredCompletion<FailureSummary>({
    systemPrompt: ANALYZER_SYSTEM_PROMPT,
    userPrompt: generateAnalyzerPrompt(evidence),
    jsonSchema: FailureSummaryJsonSchema,
  });

  if (!result.success || !result.data) {
    logger.warn(`LLM failure analysis failed: ${result.error}`);
    logger.warn("Falling back to deterministic analysis");
    return {
      summary: generateFallbackSummary(evidence),
      usedLLM: false,
    };
  }

  // Validate the LLM output
  const validation = validateFailureSummary(result.data);
  if (!validation.valid) {
    logger.warn(
      `LLM output validation failed: ${validation.errors.join(", ")}`,
    );
    logger.warn("Falling back to deterministic analysis");
    return {
      summary: generateFallbackSummary(evidence),
      usedLLM: false,
    };
  }

  // Ensure artifact paths are set correctly
  const summary = validation.data;

  // Add artifact paths if not in evidence
  if (
    evidence.screenshotPath &&
    !summary.evidence.some((e) => e.type === "screenshot")
  ) {
    summary.evidence.push({
      type: "screenshot",
      description: "Screenshot at failure",
      path: evidence.screenshotPath,
      details: null,
    });
  }

  if (evidence.tracePath && !summary.evidence.some((e) => e.type === "trace")) {
    summary.evidence.push({
      type: "trace",
      description: "Playwright trace",
      path: evidence.tracePath,
      details: null,
    });
  }

  logger.success("Failure analyzed successfully with LLM");
  return {
    summary,
    usedLLM: true,
  };
}
