/**
 * Configuration validation using Zod schemas
 */

import { z } from 'zod';
import type { AppMapConfig, MissionConfig } from './types.js';

/**
 * AppMap schema
 */
export const AppMapSchema = z.object({
  routes: z.record(z.string(), z.string()),
  selectors: z.record(z.string(), z.string()),
  apiPatterns: z.array(z.string()).optional(),
});

/**
 * Mission step schema
 */
export const MissionStepSchema = z.object({
  action: z.enum(['goto', 'click', 'fill', 'assertVisible', 'assertRoute', 'waitForVisible', 'login']),
  target: z.string().optional(),
  value: z.string().optional(),
  timeout: z.number().optional(),
});

/**
 * Mission invariants schema
 */
export const MissionInvariantsSchema = z.object({
  no_5xx: z.boolean(),
  no_uncaught_exceptions: z.boolean(),
  no_spinner_over_ms: z.number().optional(),
  spinner_selector: z.string().optional(),
});

/**
 * Mission probe schema
 */
export const MissionProbeSchema = z.object({
  type: z.string(),
  config: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Mission schema
 */
export const MissionSchema = z.object({
  name: z.string(),
  start: z.string(),
  role: z.string().optional(),
  steps: z.array(MissionStepSchema),
  invariants: MissionInvariantsSchema,
  probes: z.array(MissionProbeSchema).optional(),
});

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Validate AppMap configuration
 */
export function validateAppMap(data: unknown): ValidationResult {
  const result = AppMapSchema.safeParse(data);
  if (result.success) {
    return { valid: true, errors: [] };
  }
  return {
    valid: false,
    errors: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`),
  };
}

/**
 * Validate Mission configuration
 */
export function validateMission(data: unknown): ValidationResult {
  const result = MissionSchema.safeParse(data);
  if (result.success) {
    return { valid: true, errors: [] };
  }
  return {
    valid: false,
    errors: result.error.errors.map(e => `${e.path.join('.')}: ${e.message}`),
  };
}

/**
 * Validate mission references against appmap
 */
export function validateMissionReferences(
  mission: MissionConfig,
  appmap: AppMapConfig
): ValidationResult {
  const errors: string[] = [];

  // Check start route exists
  if (!appmap.routes[mission.start]) {
    errors.push(`Start route "${mission.start}" not found in appmap routes`);
  }

  // Check spinner_selector if specified
  if (mission.invariants.spinner_selector) {
    if (!appmap.selectors[mission.invariants.spinner_selector]) {
      errors.push(`Spinner selector "${mission.invariants.spinner_selector}" not found in appmap selectors`);
    }
  }

  // Check step references
  for (let i = 0; i < mission.steps.length; i++) {
    const step = mission.steps[i];
    if (!step) continue;

    switch (step.action) {
      case 'goto':
      case 'assertRoute':
        if (step.target && !appmap.routes[step.target]) {
          errors.push(`Step ${i + 1}: Route "${step.target}" not found in appmap routes`);
        }
        break;
      case 'click':
      case 'fill':
      case 'assertVisible':
      case 'waitForVisible':
        if (step.target && !appmap.selectors[step.target]) {
          errors.push(`Step ${i + 1}: Selector "${step.target}" not found in appmap selectors`);
        }
        break;
      case 'login':
        // Login uses specific selectors
        const loginSelectors = ['login.email', 'login.password', 'login.submit'];
        for (const sel of loginSelectors) {
          if (!appmap.selectors[sel]) {
            errors.push(`Step ${i + 1} (login): Required selector "${sel}" not found in appmap selectors`);
          }
        }
        break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
