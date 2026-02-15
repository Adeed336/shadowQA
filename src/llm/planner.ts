/**
 * Test plan generator - converts mission + appmap to TestPlan
 */

import type { AppMapConfig, MissionConfig } from '../config/types.js';
import { makeStructuredCompletion, isLLMAvailable } from './client.js';
import { 
  TestPlanJsonSchema, 
  TestPlan, 
  TestStep, 
  InvariantCheck,
  validateTestPlan 
} from './schemas.js';
import { logger } from '../utils/logger.js';

/**
 * System prompt for test plan generation
 */
const PLANNER_SYSTEM_PROMPT = `You are a test plan generator for ShadowQA, an automated QA tool.

Your task is to convert a mission definition and an appmap (routes/selectors) into a structured test plan.

Rules:
1. Each step must reference valid keys from the appmap
2. Resolve all selector and route keys to their actual values
3. Include proper timeouts for wait actions (default 5000ms if not specified)
4. The login action is a convenience that fills email, password, and clicks submit
5. Generate a human-readable description for each step
6. Set up invariant checks based on the mission configuration

You must output valid JSON matching the provided schema. Do not emit code, only JSON.`;

/**
 * Generate user prompt for test plan
 */
function generatePlannerPrompt(mission: MissionConfig, appmap: AppMapConfig): string {
  return `Generate a test plan for the following mission and appmap.

## Mission
Name: ${mission.name}
Start Route: ${mission.start}
Role: ${mission.role || 'default user'}

### Steps:
${mission.steps.map((step, i) => 
  `${i + 1}. Action: ${step.action}${step.target ? `, Target: ${step.target}` : ''}${step.value ? `, Value: ${step.value}` : ''}${step.timeout ? `, Timeout: ${step.timeout}ms` : ''}`
).join('\n')}

### Invariants:
- no_5xx: ${mission.invariants.no_5xx}
- no_uncaught_exceptions: ${mission.invariants.no_uncaught_exceptions}
${mission.invariants.no_spinner_over_ms ? `- no_spinner_over_ms: ${mission.invariants.no_spinner_over_ms}ms (selector: ${mission.invariants.spinner_selector || 'ui.spinner'})` : ''}

## AppMap

### Routes:
${Object.entries(appmap.routes).map(([key, path]) => `- ${key}: ${path}`).join('\n')}

### Selectors:
${Object.entries(appmap.selectors).map(([key, selector]) => `- ${key}: ${selector}`).join('\n')}

Generate the test plan with resolved values and descriptions.`;
}

/**
 * Fallback test plan generation without LLM
 */
function generateFallbackPlan(mission: MissionConfig, appmap: AppMapConfig): TestPlan {
  const steps: TestStep[] = [];
  let stepNumber = 1;
  
  for (const missionStep of mission.steps) {
    const step: TestStep = {
      stepNumber,
      action: missionStep.action,
      description: '',
      targetKey: null,
      resolvedValue: null,
      inputValue: null,
      timeout: null,
    };
    
    switch (missionStep.action) {
      case 'goto':
      case 'assertRoute':
        if (missionStep.target) {
          step.targetKey = missionStep.target;
          step.resolvedValue = appmap.routes[missionStep.target] ?? null;
          step.description = missionStep.action === 'goto' 
            ? `Navigate to ${missionStep.target} (${step.resolvedValue})`
            : `Assert current route is ${missionStep.target} (${step.resolvedValue})`;
        }
        break;
        
      case 'click':
        if (missionStep.target) {
          step.targetKey = missionStep.target;
          step.resolvedValue = appmap.selectors[missionStep.target] ?? null;
          step.description = `Click on ${missionStep.target}`;
        }
        break;
        
      case 'fill':
        if (missionStep.target) {
          step.targetKey = missionStep.target;
          step.resolvedValue = appmap.selectors[missionStep.target] ?? null;
          step.inputValue = missionStep.value ?? null;
          step.description = `Fill ${missionStep.target} with value`;
        }
        break;
        
      case 'assertVisible':
        if (missionStep.target) {
          step.targetKey = missionStep.target;
          step.resolvedValue = appmap.selectors[missionStep.target] ?? null;
          step.description = `Assert ${missionStep.target} is visible`;
        }
        break;
        
      case 'waitForVisible':
        if (missionStep.target) {
          step.targetKey = missionStep.target;
          step.resolvedValue = appmap.selectors[missionStep.target] ?? null;
          step.timeout = missionStep.timeout || 5000;
          step.description = `Wait for ${missionStep.target} to be visible (timeout: ${step.timeout}ms)`;
        }
        break;
        
      case 'login':
        step.description = 'Perform login with staging credentials';
        step.targetKey = 'login';
        break;
    }
    
    steps.push(step);
    stepNumber++;
  }
  
  // Build invariants
  const invariants: InvariantCheck[] = [];
  
  if (mission.invariants.no_5xx) {
    invariants.push({
      type: 'no_5xx',
      enabled: true,
      config: null,
    });
  }
  
  if (mission.invariants.no_uncaught_exceptions) {
    invariants.push({
      type: 'no_uncaught_exceptions',
      enabled: true,
      config: null,
    });
  }
  
  if (mission.invariants.no_spinner_over_ms) {
    const spinnerKey = mission.invariants.spinner_selector || 'ui.spinner';
    invariants.push({
      type: 'no_spinner_over_ms',
      enabled: true,
      config: {
        threshold: mission.invariants.no_spinner_over_ms,
        selector: appmap.selectors[spinnerKey] || spinnerKey,
        selectorKey: spinnerKey,
      },
    });
  }
  
  return {
    missionName: mission.name,
    startRoute: appmap.routes[mission.start] || mission.start,
    steps,
    invariants,
    estimatedDuration: null,
    notes: 'Generated without LLM (fallback mode)',
  };
}

/**
 * Generate a test plan from mission and appmap
 */
export async function generateTestPlan(
  mission: MissionConfig,
  appmap: AppMapConfig
): Promise<{ plan: TestPlan; usedLLM: boolean }> {
  
  // If LLM is not available, use fallback
  if (!isLLMAvailable()) {
    logger.warn('LLM not available, using fallback test plan generation');
    return {
      plan: generateFallbackPlan(mission, appmap),
      usedLLM: false,
    };
  }
  
  logger.info('Generating test plan with LLM...');
  
  const result = await makeStructuredCompletion<TestPlan>({
    systemPrompt: PLANNER_SYSTEM_PROMPT,
    userPrompt: generatePlannerPrompt(mission, appmap),
    jsonSchema: TestPlanJsonSchema,
  });
  
  if (!result.success || !result.data) {
    logger.warn(`LLM test plan generation failed: ${result.error}`);
    logger.warn('Falling back to deterministic plan generation');
    return {
      plan: generateFallbackPlan(mission, appmap),
      usedLLM: false,
    };
  }
  
  // Validate the LLM output
  const validation = validateTestPlan(result.data);
  if (!validation.valid) {
    logger.warn(`LLM output validation failed: ${validation.errors.join(', ')}`);
    logger.warn('Falling back to deterministic plan generation');
    return {
      plan: generateFallbackPlan(mission, appmap),
      usedLLM: false,
    };
  }
  
  logger.success('Test plan generated successfully with LLM');
  return {
    plan: validation.data,
    usedLLM: true,
  };
}
