/**
 * Invariant checking during test execution
 */

import type { Page, Response, Request } from 'playwright';
import type { InvariantCheck } from '../llm/schemas.js';
import { logger } from '../utils/logger.js';
import { createSafeNetworkSummary, createSafeConsoleSummary } from '../security/redaction.js';
import type { NetworkRequestSummary, ConsoleSummary } from '../security/redaction.js';

/**
 * Invariant violation
 */
export interface InvariantViolation {
  type: string;
  message: string;
  details?: unknown;
  timestamp: number;
}

/**
 * Collected evidence during execution
 */
export interface CollectedEvidence {
  consoleErrors: ConsoleSummary[];
  networkErrors: NetworkRequestSummary[];
  exceptions: Array<{ message: string; stack?: string }>;
  violations: InvariantViolation[];
}

/**
 * Invariant monitor for a page
 */
export class InvariantMonitor {
  private page: Page;
  private invariants: InvariantCheck[];
  
  private evidence: CollectedEvidence = {
    consoleErrors: [],
    networkErrors: [],
    exceptions: [],
    violations: [],
  };
  
  private spinnerStartTime: number | null = null;
  private spinnerCheckInterval: NodeJS.Timeout | null = null;
  
  constructor(
    page: Page,
    invariants: InvariantCheck[],
    _apiPatterns: string[] = ['**/api/**']  // Reserved for future filtering
  ) {
    this.page = page;
    this.invariants = invariants;
  }
  
  /**
   * Start monitoring invariants
   */
  async start(): Promise<void> {
    // Console monitoring
    this.page.on('console', (msg) => {
      const type = msg.type();
      if (type === 'error' || type === 'warning') {
        const summary = createSafeConsoleSummary(
          type === 'error' ? 'error' : 'warn',
          msg.text()
        );
        this.evidence.consoleErrors.push(summary);
        
        if (type === 'error') {
          logger.debug(`Console error: ${summary.message.substring(0, 100)}`);
        }
      }
    });
    
    // Uncaught exception monitoring
    this.page.on('pageerror', (error) => {
      const exceptionInfo = {
        message: error.message,
        stack: error.stack,
      };
      this.evidence.exceptions.push(exceptionInfo);
      
      // Check invariant
      const invariant = this.invariants.find(i => i.type === 'no_uncaught_exceptions' && i.enabled);
      if (invariant) {
        this.evidence.violations.push({
          type: 'no_uncaught_exceptions',
          message: `Uncaught exception: ${error.message}`,
          details: exceptionInfo,
          timestamp: Date.now(),
        });
        logger.error(`Invariant violation: uncaught exception - ${error.message}`);
      }
    });
    
    // Network response monitoring
    this.page.on('response', (response) => {
      this.handleResponse(response);
    });
    
    // Request failure monitoring
    this.page.on('requestfailed', (request) => {
      this.handleRequestFailed(request);
    });
    
    // Start spinner monitoring if configured
    const spinnerInvariant = this.invariants.find(
      i => i.type === 'no_spinner_over_ms' && i.enabled
    );
    if (spinnerInvariant) {
      this.startSpinnerMonitoring(spinnerInvariant);
    }
    
    logger.debug('Invariant monitoring started');
  }
  
  /**
   * Handle network response
   */
  private handleResponse(response: Response): void {
    const url = response.url();
    const status = response.status();
    
    // Track all 4xx/5xx responses
    if (status >= 400) {
      const summary = createSafeNetworkSummary(
        response.request().method(),
        url,
        status,
        response.statusText()
      );
      this.evidence.networkErrors.push(summary);
      
      logger.debug(`Network error: ${summary.method} ${summary.url} -> ${status}`);
    }
    
    // Check 5xx invariant
    if (status >= 500) {
      const invariant = this.invariants.find(i => i.type === 'no_5xx' && i.enabled);
      if (invariant) {
        this.evidence.violations.push({
          type: 'no_5xx',
          message: `Server error ${status} on ${response.request().method()} ${url}`,
          details: { url, status, method: response.request().method() },
          timestamp: Date.now(),
        });
        logger.error(`Invariant violation: 5xx response - ${status} on ${url}`);
      }
    }
  }
  
  /**
   * Handle failed requests
   */
  private handleRequestFailed(request: Request): void {
    const failure = request.failure();
    if (failure) {
      const summary = createSafeNetworkSummary(
        request.method(),
        request.url(),
        0,
        'Request failed',
        undefined,
        failure.errorText
      );
      this.evidence.networkErrors.push(summary);
      logger.debug(`Request failed: ${request.url()} - ${failure.errorText}`);
    }
  }
  
  /**
   * Start monitoring for stuck spinner
   */
  private startSpinnerMonitoring(invariant: InvariantCheck): void {
    const threshold = (invariant.config?.threshold as number) || 5000;
    const selector = (invariant.config?.selector as string) || '[data-testid="spinner"]';
    
    logger.debug(`Spinner monitoring: selector="${selector}", threshold=${threshold}ms`);
    
    this.spinnerCheckInterval = setInterval(async () => {
      try {
        const isVisible = await this.page.isVisible(selector, { timeout: 100 }).catch(() => false);
        
        if (isVisible) {
          if (this.spinnerStartTime === null) {
            this.spinnerStartTime = Date.now();
            logger.debug('Spinner detected');
          } else {
            const duration = Date.now() - this.spinnerStartTime;
            if (duration > threshold) {
              // Only add violation once
              const existingViolation = this.evidence.violations.find(
                v => v.type === 'no_spinner_over_ms'
              );
              if (!existingViolation) {
                this.evidence.violations.push({
                  type: 'no_spinner_over_ms',
                  message: `Spinner visible for ${duration}ms (threshold: ${threshold}ms)`,
                  details: { selector, duration, threshold },
                  timestamp: Date.now(),
                });
                logger.error(`Invariant violation: spinner stuck for ${duration}ms`);
              }
            }
          }
        } else {
          this.spinnerStartTime = null;
        }
      } catch {
        // Ignore errors during spinner check
      }
    }, 500);
  }
  
  /**
   * Stop monitoring
   */
  stop(): void {
    if (this.spinnerCheckInterval) {
      clearInterval(this.spinnerCheckInterval);
      this.spinnerCheckInterval = null;
    }
    logger.debug('Invariant monitoring stopped');
  }
  
  /**
   * Get collected evidence
   */
  getEvidence(): CollectedEvidence {
    return { ...this.evidence };
  }
  
  /**
   * Check if any violations occurred
   */
  hasViolations(): boolean {
    return this.evidence.violations.length > 0;
  }
  
  /**
   * Get all violations
   */
  getViolations(): InvariantViolation[] {
    return [...this.evidence.violations];
  }
}
