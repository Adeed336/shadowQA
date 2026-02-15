/**
 * Linear integration for automatic issue creation
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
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
 * File upload mutation
 */
const FILE_UPLOAD_MUTATION = `
  mutation FileUpload($contentType: String!, $filename: String!, $size: Int!) {
    fileUpload(contentType: $contentType, filename: $filename, size: $size) {
      uploadFile {
        uploadUrl
        assetUrl
        headers {
          key
          value
        }
      }
    }
  }
`;

/**
 * Attachment create mutation
 */
const ATTACHMENT_CREATE_MUTATION = `
  mutation AttachmentCreate($issueId: String!, $title: String!, $url: String!) {
    attachmentCreate(input: { issueId: $issueId, title: $title, url: $url }) {
      success
    }
  }
`;

/**
 * Upload a file to Linear and return the asset URL
 */
async function uploadFileToLinear(filePath: string, contentType: string): Promise<string | null> {
  try {
    if (!fs.existsSync(filePath)) {
      logger.debug(`File not found for upload: ${filePath}`);
      return null;
    }

    const fileBuffer = fs.readFileSync(filePath);
    const filename = path.basename(filePath);
    const size = fileBuffer.byteLength;

    logger.debug(`Uploading ${filename} (${size} bytes) to Linear...`);

    // Step 1: Request upload URL from Linear
    const uploadResult = await linearGraphQL<{
      fileUpload: {
        uploadFile: {
          uploadUrl: string;
          assetUrl: string;
          headers: Array<{ key: string; value: string }>;
        };
      };
    }>(FILE_UPLOAD_MUTATION, { contentType, filename, size });

    if (uploadResult.errors?.length) {
      logger.debug(`Linear file upload mutation failed: ${uploadResult.errors[0]?.message ?? 'unknown'}`);
      return null;
    }

    const uploadFile = uploadResult.data?.fileUpload?.uploadFile;
    if (!uploadFile) {
      logger.debug('No upload URL returned from Linear');
      return null;
    }

    // Step 2: PUT the file to the upload URL with required headers
    const uploadHeaders: Record<string, string> = {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000',
    };
    for (const header of uploadFile.headers) {
      uploadHeaders[header.key] = header.value;
    }

    const putResponse = await fetch(uploadFile.uploadUrl, {
      method: 'PUT',
      headers: uploadHeaders,
      body: fileBuffer,
    });

    if (!putResponse.ok) {
      logger.debug(`File upload PUT failed: ${putResponse.status} ${putResponse.statusText}`);
      return null;
    }

    logger.debug(`File uploaded successfully: ${uploadFile.assetUrl}`);
    return uploadFile.assetUrl;
  } catch (error) {
    logger.debug(`File upload error: ${error instanceof Error ? error.message : 'unknown'}`);
    return null;
  }
}

/**
 * Attach a file link to a Linear issue
 */
async function attachToIssue(issueId: string, title: string, url: string): Promise<void> {
  try {
    await linearGraphQL(ATTACHMENT_CREATE_MUTATION, { issueId, title, url });
    logger.debug(`Attachment added to issue: ${title}`);
  } catch (error) {
    logger.debug(`Failed to add attachment: ${error instanceof Error ? error.message : 'unknown'}`);
  }
}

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
  runSummary: RunSummary,
  screenshotUrl?: string | null,
  traceUrl?: string | null,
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
    if (evidence.type === 'screenshot' && screenshotUrl) {
      sections.push(`- **Screenshot:** ${evidence.description}`);
      sections.push(``);
      sections.push(`![Failure Screenshot](${screenshotUrl})`);
      sections.push(``);
    } else if (evidence.type === 'trace' && traceUrl) {
      sections.push(`- **Trace:** [Download Playwright Trace](${traceUrl})`);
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
  
  // Uploaded artifacts
  const hasUploads = screenshotUrl || traceUrl;
  if (hasUploads) {
    sections.push(`## Artifacts`);
    if (screenshotUrl) {
      sections.push(`- [Failure Screenshot](${screenshotUrl})`);
    }
    if (traceUrl) {
      sections.push(`- [Playwright Trace (trace.zip)](${traceUrl})`);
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
    // Upload screenshot and trace to Linear
    let screenshotUrl: string | null = null;
    let traceUrl: string | null = null;

    if (runSummary.artifactPaths?.screenshotPath) {
      logger.info('Uploading screenshot to Linear...');
      screenshotUrl = await uploadFileToLinear(
        runSummary.artifactPaths.screenshotPath,
        'image/png'
      );
      if (screenshotUrl) {
        logger.success('Screenshot uploaded');
      }
    }

    if (runSummary.artifactPaths?.tracePath) {
      logger.info('Uploading trace to Linear...');
      traceUrl = await uploadFileToLinear(
        runSummary.artifactPaths.tracePath,
        'application/zip'
      );
      if (traceUrl) {
        logger.success('Trace uploaded');
      }
    }

    const description = buildIssueDescription(failureSummary, runSummary, screenshotUrl, traceUrl);
    
    // Sanitize title: strip newlines, limit length for Linear API
    const rawTitle = failureSummary.title.replace(/[\r\n]+/g, ' ').trim();
    const safeTitle = `[ShadowQA] ${rawTitle}`.substring(0, 200);
    
    const input: Record<string, unknown> = {
      teamId: envConfig.linearTeamId,
      title: safeTitle,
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
      logger.debug(`Linear input title length: ${(input['title'] as string).length}`);
      logger.debug(`Linear input teamId: ${envConfig.linearTeamId}`);
      if (envConfig.linearProjectId) {
        logger.debug(`Linear input projectId: ${envConfig.linearProjectId}`);
      }
      return { success: false, error: errorMsg };
    }
    
    const issue = result.data?.issueCreate?.issue;
    
    if (result.data?.issueCreate?.success && issue) {
      logger.success(`Linear issue created: ${issue.identifier}`);
      logger.info(`Issue URL: ${issue.url}`);
      
      // Attach uploaded files to the issue
      if (screenshotUrl) {
        await attachToIssue(issue.id, 'Failure Screenshot', screenshotUrl);
      }
      if (traceUrl) {
        await attachToIssue(issue.id, 'Playwright Trace (trace.zip)', traceUrl);
      }
      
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
