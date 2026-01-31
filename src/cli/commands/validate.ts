/**
 * Validate command - validates configuration without running tests
 */

import * as path from 'node:path';
import chalk from 'chalk';
import { validateConfig, listMissions, resolveConfigDir } from '../../config/loader.js';
import { getEnvConfig } from '../../config/types.js';
import type { ValidateOptions } from '../../config/types.js';
import { getRedactedEnvDisplay } from '../../security/redaction.js';
import { testLLMConnection, isLLMAvailable } from '../../llm/client.js';
import { isLinearConfigured } from '../../integrations/linear.js';
import { logger } from '../../utils/logger.js';

/**
 * Execute the validate command
 */
export async function executeValidate(options: ValidateOptions): Promise<boolean> {
  logger.section('ShadowQA Configuration Validation');
  logger.divider();
  
  // Resolve paths
  const repoPath = path.resolve(options.repo);
  const configDir = resolveConfigDir(options);
  
  logger.info(`Target repo: ${repoPath}`);
  logger.info(`Config directory: ${configDir}`);
  logger.info(`Mission: ${options.mission}`);
  logger.divider();
  
  // List available missions
  const missions = listMissions(configDir);
  if (missions.length > 0) {
    logger.info('Available missions:');
    for (const m of missions) {
      const indicator = m === options.mission ? chalk.green('→') : ' ';
      console.log(`  ${indicator} ${m}`);
    }
  } else {
    logger.warn('No missions found in config directory');
  }
  logger.divider();
  
  // Validate configuration
  logger.section('Configuration Validation');
  const validation = validateConfig(options);
  
  if (validation.errors.length > 0) {
    logger.error('Configuration errors:');
    for (const error of validation.errors) {
      console.log(chalk.red(`  ✗ ${error}`));
    }
  }
  
  if (validation.warnings.length > 0) {
    logger.warn('Warnings:');
    for (const warning of validation.warnings) {
      console.log(chalk.yellow(`  ⚠ ${warning}`));
    }
  }
  
  if (validation.valid && validation.warnings.length === 0) {
    logger.success('Configuration is valid');
  } else if (validation.valid) {
    logger.success('Configuration is valid (with warnings)');
  }
  
  logger.divider();
  
  // Check environment variables
  logger.section('Environment Variables');
  const envConfig = getEnvConfig();
  
  const envChecks = [
    { name: 'OPENAI_API_KEY', required: true, value: getRedactedEnvDisplay('OPENAI_API_KEY') },
    { name: 'SHADOWQA_LLM_MODEL', required: false, value: envConfig.llmModel },
    { name: 'STAGING_USER_EMAIL', required: false, value: getRedactedEnvDisplay('STAGING_USER_EMAIL') },
    { name: 'STAGING_USER_PASSWORD', required: false, value: getRedactedEnvDisplay('STAGING_USER_PASSWORD') },
    { name: 'LINEAR_API_KEY', required: false, value: getRedactedEnvDisplay('LINEAR_API_KEY') },
    { name: 'LINEAR_TEAM_ID', required: false, value: envConfig.linearTeamId || '(not set)' },
    { name: 'LINEAR_PROJECT_ID', required: false, value: envConfig.linearProjectId || '(not set)' },
    { name: 'SHADOWQA_ALLOWED_BASEURL_REGEX', required: false, value: envConfig.allowedBaseUrlRegex },
  ];
  
  for (const check of envChecks) {
    const isSet = check.value !== '(not set)';
    const icon = isSet ? chalk.green('✓') : (check.required ? chalk.red('✗') : chalk.gray('○'));
    const label = check.required ? '(required)' : '(optional)';
    console.log(`  ${icon} ${check.name} ${chalk.gray(label)}: ${check.value}`);
  }
  
  logger.divider();
  
  // Test LLM connectivity
  logger.section('LLM Connectivity');
  if (isLLMAvailable()) {
    logger.info('Testing OpenAI connection...');
    const llmTest = await testLLMConnection();
    if (llmTest.connected) {
      logger.success(`LLM connected (model: ${envConfig.llmModel})`);
    } else {
      logger.error(`LLM connection failed: ${llmTest.error}`);
    }
  } else {
    logger.warn('LLM not configured - will use fallback test plan generation');
  }
  
  logger.divider();
  
  // Check Linear integration
  logger.section('Linear Integration');
  if (isLinearConfigured()) {
    logger.success('Linear is configured - issues will be created on failure');
  } else {
    logger.info('Linear not configured - ticket creation will be skipped');
    logger.info('To enable, set LINEAR_API_KEY and LINEAR_TEAM_ID');
  }
  
  logger.divider();
  
  // Summary
  logger.section('Summary');
  if (validation.valid) {
    logger.success('Configuration is ready for use');
    logger.info('Run with: shadowqa run --repo <path> --base-url <url> --mission ' + options.mission);
  } else {
    logger.error('Configuration has errors - please fix before running');
  }
  
  return validation.valid;
}
