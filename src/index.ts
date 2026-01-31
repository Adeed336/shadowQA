#!/usr/bin/env node

/**
 * ShadowQA CLI - AI-powered exploratory QA tool
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as dotenvConfig } from 'dotenv';
import { Command } from 'commander';
import { executeRunCommand } from './cli/commands/run.js';
import { executeValidate } from './cli/commands/validate.js';
import { logger } from './utils/logger.js';

// Load .env from the ShadowQA project root (where package.json lives)
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Go up from dist/ to project root
const projectRoot = path.resolve(__dirname, '..');
const envPath = path.join(projectRoot, '.env');

if (fs.existsSync(envPath)) {
  dotenvConfig({ path: envPath });
  // Don't log that we loaded it to avoid leaking info
}

const program = new Command();

program
  .name('shadowqa')
  .description('AI-powered exploratory QA tool with auto-ticketing')
  .version('1.0.0');

// Run command
program
  .command('run')
  .description('Execute a mission against a target application')
  .requiredOption('--repo <path>', 'Path to the target repository')
  .requiredOption('--base-url <url>', 'Base URL of the staging environment')
  .requiredOption('--mission <name>', 'Name of the mission to execute')
  .option('--config-dir <path>', 'Custom config directory (defaults to <repo>/shadowqa/)')
  .option('--debug', 'Enable debug logging')
  .action(async (options) => {
    if (options.debug) {
      logger.setLevel('debug');
    }
    
    try {
      const success = await executeRunCommand({
        repo: options.repo,
        baseUrl: options.baseUrl,
        mission: options.mission,
        configDir: options.configDir,
      });
      
      process.exit(success ? 0 : 1);
    } catch (error) {
      logger.error(`Fatal error: ${error instanceof Error ? error.message : 'Unknown error'}`);
      process.exit(1);
    }
  });

// Validate command
program
  .command('validate')
  .description('Validate configuration without running tests')
  .requiredOption('--repo <path>', 'Path to the target repository')
  .requiredOption('--mission <name>', 'Name of the mission to validate')
  .option('--config-dir <path>', 'Custom config directory (defaults to <repo>/shadowqa/)')
  .option('--debug', 'Enable debug logging')
  .action(async (options) => {
    if (options.debug) {
      logger.setLevel('debug');
    }
    
    try {
      const valid = await executeValidate({
        repo: options.repo,
        mission: options.mission,
        configDir: options.configDir,
      });
      
      process.exit(valid ? 0 : 1);
    } catch (error) {
      logger.error(`Fatal error: ${error instanceof Error ? error.message : 'Unknown error'}`);
      process.exit(1);
    }
  });

// Parse arguments
program.parse();
