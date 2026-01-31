/**
 * Playwright action implementations
 */

import type { Page } from 'playwright';
import type { AppMapConfig } from '../config/types.js';
import type { TestStep } from '../llm/schemas.js';
import { getEnvConfig } from '../config/types.js';
import { logger } from '../utils/logger.js';

/**
 * Action execution result
 */
export interface ActionResult {
  success: boolean;
  error?: string;
  duration: number;
}

/**
 * Execute a goto action
 */
async function executeGoto(
  page: Page,
  step: TestStep,
  baseUrl: string
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const path = step.resolvedValue || step.targetKey || '/';
    const url = new URL(path, baseUrl).toString();
    
    logger.debug(`Navigating to: ${url}`);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Navigation failed',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute a click action
 */
async function executeClick(
  page: Page,
  step: TestStep
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const selector = step.resolvedValue || step.targetKey;
    if (!selector) {
      return {
        success: false,
        error: 'No selector provided for click action',
        duration: Date.now() - start,
      };
    }
    
    logger.debug(`Clicking: ${selector}`);
    await page.click(selector, { timeout: step.timeout || 10000 });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Click failed',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute a fill action
 */
async function executeFill(
  page: Page,
  step: TestStep
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const selector = step.resolvedValue || step.targetKey;
    if (!selector) {
      return {
        success: false,
        error: 'No selector provided for fill action',
        duration: Date.now() - start,
      };
    }
    
    const value = step.inputValue || '';
    
    logger.debug(`Filling ${selector} with value`);
    await page.fill(selector, value, { timeout: step.timeout || 10000 });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Fill failed',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute an assertVisible action
 */
async function executeAssertVisible(
  page: Page,
  step: TestStep
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const selector = step.resolvedValue || step.targetKey;
    if (!selector) {
      return {
        success: false,
        error: 'No selector provided for assertVisible action',
        duration: Date.now() - start,
      };
    }
    
    logger.debug(`Asserting visible: ${selector}`);
    await page.waitForSelector(selector, { 
      state: 'visible', 
      timeout: step.timeout || 10000 
    });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Element not visible',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute an assertRoute action
 */
async function executeAssertRoute(
  page: Page,
  step: TestStep,
  _baseUrl: string
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const expectedPath = step.resolvedValue || step.targetKey || '/';
    const currentUrl = new URL(page.url());
    
    logger.debug(`Asserting route: ${expectedPath} (current: ${currentUrl.pathname})`);
    
    // Check if the pathname matches or starts with the expected path
    if (!currentUrl.pathname.startsWith(expectedPath)) {
      return {
        success: false,
        error: `Route assertion failed: expected "${expectedPath}", got "${currentUrl.pathname}"`,
        duration: Date.now() - start,
      };
    }
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Route assertion failed',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute a waitForVisible action
 */
async function executeWaitForVisible(
  page: Page,
  step: TestStep
): Promise<ActionResult> {
  const start = Date.now();
  
  try {
    const selector = step.resolvedValue || step.targetKey;
    if (!selector) {
      return {
        success: false,
        error: 'No selector provided for waitForVisible action',
        duration: Date.now() - start,
      };
    }
    
    const timeout = step.timeout || 5000;
    
    logger.debug(`Waiting for visible: ${selector} (timeout: ${timeout}ms)`);
    await page.waitForSelector(selector, { 
      state: 'visible', 
      timeout 
    });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Wait for visible timed out',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute a login convenience action
 */
async function executeLogin(
  page: Page,
  appmap: AppMapConfig
): Promise<ActionResult> {
  const start = Date.now();
  const envConfig = getEnvConfig();
  
  try {
    const email = envConfig.stagingUserEmail;
    const password = envConfig.stagingUserPassword;
    
    if (!email || !password) {
      return {
        success: false,
        error: 'STAGING_USER_EMAIL and STAGING_USER_PASSWORD must be set for login action',
        duration: Date.now() - start,
      };
    }
    
    const emailSelector = appmap.selectors['login.email'];
    const passwordSelector = appmap.selectors['login.password'];
    const submitSelector = appmap.selectors['login.submit'];
    
    if (!emailSelector || !passwordSelector || !submitSelector) {
      return {
        success: false,
        error: 'Login selectors (login.email, login.password, login.submit) must be defined in appmap',
        duration: Date.now() - start,
      };
    }
    
    logger.debug('Performing login sequence');
    
    // Fill email
    await page.fill(emailSelector, email, { timeout: 10000 });
    
    // Fill password
    await page.fill(passwordSelector, password, { timeout: 10000 });
    
    // Click submit
    await page.click(submitSelector, { timeout: 10000 });
    
    // Wait a moment for login to process
    await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {
      // networkidle might not always work, continue anyway
    });
    
    return { success: true, duration: Date.now() - start };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Login failed',
      duration: Date.now() - start,
    };
  }
}

/**
 * Execute a single test step
 */
export async function executeStep(
  page: Page,
  step: TestStep,
  baseUrl: string,
  appmap: AppMapConfig
): Promise<ActionResult> {
  switch (step.action) {
    case 'goto':
      return executeGoto(page, step, baseUrl);
    case 'click':
      return executeClick(page, step);
    case 'fill':
      return executeFill(page, step);
    case 'assertVisible':
      return executeAssertVisible(page, step);
    case 'assertRoute':
      return executeAssertRoute(page, step, baseUrl);
    case 'waitForVisible':
      return executeWaitForVisible(page, step);
    case 'login':
      return executeLogin(page, appmap);
    default:
      return {
        success: false,
        error: `Unknown action: ${step.action}`,
        duration: 0,
      };
  }
}
