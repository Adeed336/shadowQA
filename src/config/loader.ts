/**
 * Configuration loader - resolves and loads config from target repo or custom dir
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { 
  AppMapConfig, 
  MissionConfig, 
  ResolvedConfig,
  RunOptions,
  ValidateOptions,
} from './types.js';
import { 
  validateAppMap, 
  validateMission, 
  validateMissionReferences 
} from './validation.js';
import { logger } from '../utils/logger.js';

/**
 * Resolve the config directory based on options
 */
export function resolveConfigDir(options: { repo: string; configDir?: string }): string {
  if (options.configDir) {
    const resolved = path.resolve(options.configDir);
    logger.debug(`Using custom config directory: ${resolved}`);
    return resolved;
  }
  
  const defaultDir = path.resolve(options.repo, 'shadowqa');
  logger.debug(`Using default config directory: ${defaultDir}`);
  return defaultDir;
}

/**
 * Load and validate appmap.json
 */
export function loadAppMap(configDir: string): AppMapConfig {
  const appmapPath = path.join(configDir, 'appmap.json');
  
  if (!fs.existsSync(appmapPath)) {
    throw new Error(`AppMap not found at: ${appmapPath}`);
  }

  const content = fs.readFileSync(appmapPath, 'utf-8');
  let data: unknown;
  
  try {
    data = JSON.parse(content);
  } catch (e) {
    throw new Error(`Failed to parse appmap.json: ${e instanceof Error ? e.message : 'Unknown error'}`);
  }

  const validation = validateAppMap(data);
  if (!validation.valid) {
    throw new Error(`Invalid appmap.json:\n${validation.errors.join('\n')}`);
  }

  const appmap = data as AppMapConfig;
  
  // Apply default apiPatterns if missing
  if (!appmap.apiPatterns) {
    appmap.apiPatterns = ['**/api/**'];
  }

  logger.debug(`Loaded appmap with ${Object.keys(appmap.routes).length} routes and ${Object.keys(appmap.selectors).length} selectors`);
  
  return appmap;
}

/**
 * Load and validate a mission YAML file
 */
export function loadMission(configDir: string, missionName: string): MissionConfig {
  const missionPath = path.join(configDir, 'missions', `${missionName}.yaml`);
  
  if (!fs.existsSync(missionPath)) {
    // Try .yml extension
    const altPath = path.join(configDir, 'missions', `${missionName}.yml`);
    if (fs.existsSync(altPath)) {
      return loadMissionFromPath(altPath);
    }
    throw new Error(`Mission not found at: ${missionPath}`);
  }

  return loadMissionFromPath(missionPath);
}

/**
 * Load mission from a specific path
 */
function loadMissionFromPath(missionPath: string): MissionConfig {
  const content = fs.readFileSync(missionPath, 'utf-8');
  let data: unknown;
  
  try {
    data = parseYaml(content);
  } catch (e) {
    throw new Error(`Failed to parse mission YAML: ${e instanceof Error ? e.message : 'Unknown error'}`);
  }

  const validation = validateMission(data);
  if (!validation.valid) {
    throw new Error(`Invalid mission YAML:\n${validation.errors.join('\n')}`);
  }

  const mission = data as MissionConfig;
  logger.debug(`Loaded mission "${mission.name}" with ${mission.steps.length} steps`);
  
  return mission;
}

/**
 * List available missions in config dir
 */
export function listMissions(configDir: string): string[] {
  const missionsDir = path.join(configDir, 'missions');
  
  if (!fs.existsSync(missionsDir)) {
    return [];
  }

  const files = fs.readdirSync(missionsDir);
  return files
    .filter(f => f.endsWith('.yaml') || f.endsWith('.yml'))
    .map(f => f.replace(/\.ya?ml$/, ''));
}

/**
 * Ensure output directories exist
 */
function ensureOutputDirs(configDir: string): { generatedDir: string; artifactsDir: string } {
  const generatedDir = path.join(configDir, '.generated');
  const artifactsDir = path.join(configDir, 'artifacts');
  
  if (!fs.existsSync(generatedDir)) {
    fs.mkdirSync(generatedDir, { recursive: true });
  }
  if (!fs.existsSync(artifactsDir)) {
    fs.mkdirSync(artifactsDir, { recursive: true });
  }
  
  return { generatedDir, artifactsDir };
}

/**
 * Load and resolve all configuration for a run
 */
export function loadConfig(options: RunOptions | ValidateOptions): ResolvedConfig {
  const configDir = resolveConfigDir(options);
  
  // Verify config directory exists
  if (!fs.existsSync(configDir)) {
    throw new Error(`Config directory not found: ${configDir}`);
  }

  // Load appmap and mission
  const appmap = loadAppMap(configDir);
  const mission = loadMission(configDir, options.mission);

  // Validate cross-references
  const refValidation = validateMissionReferences(mission, appmap);
  if (!refValidation.valid) {
    throw new Error(`Mission references invalid:\n${refValidation.errors.join('\n')}`);
  }

  // Ensure output directories
  const { generatedDir, artifactsDir } = ensureOutputDirs(configDir);

  return {
    configDir,
    appmap,
    mission,
    generatedDir,
    artifactsDir,
  };
}

/**
 * Validate configuration without loading for run
 */
export function validateConfig(options: ValidateOptions): { 
  valid: boolean; 
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const configDir = resolveConfigDir(options);

  // Check config directory
  if (!fs.existsSync(configDir)) {
    errors.push(`Config directory not found: ${configDir}`);
    return { valid: false, errors, warnings };
  }

  // Check appmap.json
  const appmapPath = path.join(configDir, 'appmap.json');
  if (!fs.existsSync(appmapPath)) {
    errors.push(`AppMap not found at: ${appmapPath}`);
  }

  // Check missions directory
  const missionsDir = path.join(configDir, 'missions');
  if (!fs.existsSync(missionsDir)) {
    errors.push(`Missions directory not found at: ${missionsDir}`);
  }

  // Try to load and validate
  let appmap: AppMapConfig | null = null;
  let mission: MissionConfig | null = null;

  if (fs.existsSync(appmapPath)) {
    try {
      appmap = loadAppMap(configDir);
    } catch (e) {
      errors.push(e instanceof Error ? e.message : 'Failed to load appmap');
    }
  }

  try {
    mission = loadMission(configDir, options.mission);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : 'Failed to load mission');
  }

  // Cross-reference validation
  if (appmap && mission) {
    const refValidation = validateMissionReferences(mission, appmap);
    if (!refValidation.valid) {
      errors.push(...refValidation.errors);
    }
  }

  // Check for login step requirements
  if (mission) {
    const hasLogin = mission.steps.some(s => s.action === 'login');
    if (hasLogin) {
      if (!process.env['STAGING_USER_EMAIL']) {
        warnings.push('Mission has login step but STAGING_USER_EMAIL is not set');
      }
      if (!process.env['STAGING_USER_PASSWORD']) {
        warnings.push('Mission has login step but STAGING_USER_PASSWORD is not set');
      }
    }
  }

  // Check for optional fixtures directory
  const fixturesDir = path.join(configDir, 'fixtures');
  if (!fs.existsSync(fixturesDir)) {
    warnings.push('No fixtures directory found (optional)');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}
