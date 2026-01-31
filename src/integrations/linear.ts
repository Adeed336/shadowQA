/**
 * Linear integration for automatic issue creation
 */

import { getEnvConfig } from '../config/types.js';
import { logger } from '../utils/logger.js';
import { redactText } from '../security/redaction.js';
import type { FailureSummary } from '../llm/schemas.js';
import type { RunSummary } from '../runner/artifacts.js';

/**
 * Linear GraphQL endpoint
 */
const LINEAR_API_URL = 'https://api.linear.app/graphql';

/**
 * Check if Linear is configured
 */
export function isLinearConfigured(): boolean {
  const envConfig = getEnvConfig();
  return !!(envConfig.linearApiKey && envConfig.linearTeamId);
}

/**
 * Linear issue creation result
 */
export interface LinearIssueResult {
  success: boolean;
  issueId?: string;
  issueUrl?: string;
  error?: string;
}

/**
 * Make a GraphQL request to Linear
 */
async function linearGraphQL<T>(
  query: string,
  variables: Record<string, unknown>
): Promise<{ data?: T; errors?: Array<{ message: string }> }> {
  const envConfig = getEnvConfig();
  
  if (!envConfig.linearApiKey) {
    throw new Error('LINEAR_API_KEY not configured');
  }
  
  const response = await fetch(LINEAR_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': envConfig.linearApiKey,
    },
    body: JSON.stringify({ query, variables }),
  });
  
  if (!response.ok) {
    throw new Error(`Linear API error: ${response.status} ${response.statusText}`);
  }
  
  return response.json() as Promise<{ data?: T; errors?: Array<{ message: string }> }>;
}

/**
 * Create issue mutation
 */
const CREATE_ISSUE_MUTATION = `
  mutation CreateIssue($input: IssueCreateInput!) {
    issueCreate(input: $input) {
      success
      issue {
        id
        identifier
        url
      }
    }
  }
`;

/**
 * Map severity to Linear priority (1 = urgent, 4 = low, 0 = no priority)
 */
function mapSeverityToPriority(severity: string): number {
  switch (severity) {
    case 'critical': return 1;
    case 'high': return 2;
    case 'medium': return 3;
    case 'low': return 4;
    default: return 3;
  }
}

/**
 * Build issue description from failure summary
 */
function buildIssueDescription(
  failureSummary: FailureSummary,
  runSummary: RunSummary
): string {
  const sections: string[] = [];
  
  // Header
  sections.push(`## ShadowQA Automated Issue`);
  sections.push(`**Run ID:** ${runSummary.runId}`);
  sections.push(`**Mission:** ${runSummary.missionName}`);
  sections.push(`**Base URL:** ${runSummary.baseUrl}`);
  sections.push(`**Timestamp:** ${runSummary.startTime}`);
  sections.push('');
  
  // Failure info
  sections.push(`## Failure Details`);
  sections.push(`**Category:** ${failureSummary.category}`);
  if (failureSummary.failedAtStep) {
    sections.push(`**Failed at step:** ${failureSummary.failedAtStep}`);
  }
  sections.push('');
  
  // Suspected cause
  sections.push(`## Suspected Cause`);
  sections.push(failureSummary.suspectedCause);
  sections.push('');
  
  // Reproduction steps
  sections.push(`## Reproduction Steps`);
  for (const step of failureSummary.reproSteps) {
    const icon = step.result === 'success' ? '✓' : step.result === 'failed' ? '✗' : '○';
    sections.push(`${step.stepNumber}. [${icon}] **${step.action}** - ${step.description}`);
  }
  sections.push('');
  
  // Evidence
  sections.push(`## Evidence`);
  for (const evidence of failureSummary.evidence) {
    if (evidence.path) {
      sections.push(`- **${evidence.type}:** ${evidence.description}`);
      sections.push(`  - Path: \`${evidence.path}\``);
    } else if (evidence.details) {
      sections.push(`- **${evidence.type}:** ${evidence.description}`);
      sections.push('  ```');
      sections.push(`  ${evidence.details.substring(0, 500)}`);
      if (evidence.details.length > 500) {
        sections.push('  ... (truncated)');
      }
      sections.push('  ```');
    } else {
      sections.push(`- **${evidence.type}:** ${evidence.description}`);
    }
  }
  sections.push('');
  
  // Artifact paths
  if (runSummary.artifactPaths) {
    sections.push(`## Artifact Paths`);
    sections.push(`- Run directory: \`${runSummary.artifactPaths.runDir}\``);
    if (runSummary.artifactPaths.tracePath) {
      sections.push(`- Trace: \`${runSummary.artifactPaths.tracePath}\``);
    }
    if (runSummary.artifactPaths.screenshotPath) {
      sections.push(`- Screenshot: \`${runSummary.artifactPaths.screenshotPath}\``);
    }
    sections.push('');
  }
  
  // Footer
  sections.push('---');
  sections.push('*This issue was automatically created by ShadowQA*');
  
  return sections.join('\n');
}

/**
 * Create a Linear issue for a failed run
 */
export async function createLinearIssue(
  failureSummary: FailureSummary,
  runSummary: RunSummary
): Promise<LinearIssueResult> {
  if (!isLinearConfigured()) {
    logger.info('Linear not configured; skipping ticket creation.');
    return { success: false, error: 'Linear not configured' };
  }
  
  const envConfig = getEnvConfig();
  
  logger.info('Creating Linear issue...');
  
  try {
    const description = buildIssueDescription(failureSummary, runSummary);
    
    const input: Record<string, unknown> = {
      teamId: envConfig.linearTeamId,
      title: `[ShadowQA] ${failureSummary.title}`,
      description,
      priority: mapSeverityToPriority(failureSummary.severity),
    };
    
    // Add project if configured
    if (envConfig.linearProjectId) {
      input['projectId'] = envConfig.linearProjectId;
    }
    
    // Add labels if we want to create/use them (simplified for MVP - just use description)
    
    const result = await linearGraphQL<{
      issueCreate: {
        success: boolean;
        issue?: {
          id: string;
          identifier: string;
          url: string;
        };
      };
    }>(CREATE_ISSUE_MUTATION, { input });
    
    if (result.errors && result.errors.length > 0) {
      const errorMsg = result.errors.map(e => e.message).join(', ');
      logger.error(`Failed to create Linear issue: ${redactText(errorMsg)}`);
      return { success: false, error: errorMsg };
    }
    
    const issue = result.data?.issueCreate?.issue;
    
    if (result.data?.issueCreate?.success && issue) {
      logger.success(`Linear issue created: ${issue.identifier}`);
      logger.info(`Issue URL: ${issue.url}`);
      
      return {
        success: true,
        issueId: issue.identifier,
        issueUrl: issue.url,
      };
    }
    
    return { success: false, error: 'Issue creation returned no issue data' };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`Failed to create Linear issue: ${redactText(errorMsg)}`);
    return { success: false, error: errorMsg };
  }
}
