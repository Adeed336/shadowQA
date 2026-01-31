/**
 * Configuration types for ShadowQA
 */

/**
 * AppMap configuration - maps logical names to routes and selectors
 */
export interface AppMapConfig {
  routes: Record<string, string>;
  selectors: Record<string, string>;
  apiPatterns?: string[];
}

/**
 * Mission invariants configuration
 */
export interface MissionInvariants {
  no_5xx: boolean;
  no_uncaught_exceptions: boolean;
  no_spinner_over_ms?: number;
  spinner_selector?: string;
}

/**
 * Mission step types
 */
export type MissionStepType = 
  | 'goto'
  | 'click'
  | 'fill'
  | 'assertVisible'
  | 'assertRoute'
  | 'waitForVisible'
  | 'login';

/**
 * Mission step definition
 */
export interface MissionStep {
  action: MissionStepType;
  target?: string;      // Route key or selector key
  value?: string;       // Value for fill actions
  timeout?: number;     // Timeout in ms for wait actions
}

/**
 * Mission probe definition (extensible for future use)
 */
export interface MissionProbe {
  type: string;
  config?: Record<string, unknown>;
}

/**
 * Mission configuration
 */
export interface MissionConfig {
  name: string;
  start: string;        // Route key
  role?: string;        // Optional role description
  steps: MissionStep[];
  invariants: MissionInvariants;
  probes?: MissionProbe[];
}

/**
 * Resolved configuration with paths
 */
export interface ResolvedConfig {
  configDir: string;
  appmap: AppMapConfig;
  mission: MissionConfig;
  generatedDir: string;
  artifactsDir: string;
}

/**
 * CLI run options
 */
export interface RunOptions {
  repo: string;
  baseUrl: string;
  mission: string;
  configDir?: string;
}

/**
 * CLI validate options
 */
export interface ValidateOptions {
  repo: string;
  mission: string;
  configDir?: string;
}

/**
 * Environment configuration
 */
export interface EnvConfig {
  openaiApiKey?: string;
  llmModel: string;
  stagingUserEmail?: string;
  stagingUserPassword?: string;
  linearApiKey?: string;
  linearTeamId?: string;
  linearProjectId?: string;
  allowedBaseUrlRegex: string;
}

/**
 * Get environment configuration with defaults
 */
export function getEnvConfig(): EnvConfig {
  return {
    openaiApiKey: process.env['OPENAI_API_KEY'],
    llmModel: process.env['SHADOWQA_LLM_MODEL'] || 'gpt-4o',
    stagingUserEmail: process.env['STAGING_USER_EMAIL'],
    stagingUserPassword: process.env['STAGING_USER_PASSWORD'],
    linearApiKey: process.env['LINEAR_API_KEY'],
    linearTeamId: process.env['LINEAR_TEAM_ID'],
    linearProjectId: process.env['LINEAR_PROJECT_ID'],
    allowedBaseUrlRegex: process.env['SHADOWQA_ALLOWED_BASEURL_REGEX'] || '.*staging.*|localhost|127\\.0\\.0\\.1',
  };
}
