/**
 * URL allowlist validation for base URLs
 */

import { getEnvConfig } from '../config/types.js';
import { logger } from '../utils/logger.js';

/**
 * Validate that a base URL is allowed
 */
export function validateBaseUrl(baseUrl: string): { valid: boolean; error?: string } {
  const envConfig = getEnvConfig();
  const allowedPattern = envConfig.allowedBaseUrlRegex;
  
  try {
    // Parse the URL to validate format
    const parsed = new URL(baseUrl);
    
    // Check protocol
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        error: `Invalid protocol: ${parsed.protocol}. Only http: and https: are allowed.`,
      };
    }
    
    // Check against allowlist regex
    const regex = new RegExp(allowedPattern, 'i');
    const fullUrl = parsed.toString();
    
    if (!regex.test(fullUrl)) {
      return {
        valid: false,
        error: `Base URL "${baseUrl}" does not match allowed pattern: ${allowedPattern}\n` +
               `Set SHADOWQA_ALLOWED_BASEURL_REGEX to customize the allowlist.`,
      };
    }
    
    logger.debug(`Base URL validated: ${baseUrl}`);
    return { valid: true };
    
  } catch (e) {
    return {
      valid: false,
      error: `Invalid URL format: ${baseUrl}. ${e instanceof Error ? e.message : ''}`,
    };
  }
}

/**
 * Check if URL matches staging-like patterns (informational)
 */
export function isStagingLike(baseUrl: string): boolean {
  const stagingPatterns = [
    /staging/i,
    /stage/i,
    /dev/i,
    /test/i,
    /qa/i,
    /localhost/i,
    /127\.0\.0\.1/,
    /\.local/i,
    /preview/i,
    /sandbox/i,
  ];
  
  return stagingPatterns.some(pattern => pattern.test(baseUrl));
}

/**
 * Warn if URL looks like production
 */
export function warnIfProduction(baseUrl: string): void {
  if (!isStagingLike(baseUrl)) {
    logger.warn(
      `Base URL "${baseUrl}" does not look like a staging/test environment.\n` +
      `ShadowQA is designed for testing against non-production environments.\n` +
      `Proceeding anyway based on allowlist configuration.`
    );
  }
}
