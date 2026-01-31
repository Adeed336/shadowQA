/**
 * Logger utility with colored output
 */

import chalk from 'chalk';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

let currentLevel: LogLevel = 'info';

const levelPriority: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

function shouldLog(level: LogLevel): boolean {
  return levelPriority[level] >= levelPriority[currentLevel];
}

function timestamp(): string {
  return new Date().toISOString().substring(11, 23);
}

export const logger = {
  setLevel(level: LogLevel): void {
    currentLevel = level;
  },

  debug(message: string, ...args: unknown[]): void {
    if (shouldLog('debug')) {
      console.log(chalk.gray(`[${timestamp()}] DEBUG:`), message, ...args);
    }
  },

  info(message: string, ...args: unknown[]): void {
    if (shouldLog('info')) {
      console.log(chalk.blue(`[${timestamp()}]`), message, ...args);
    }
  },

  success(message: string, ...args: unknown[]): void {
    if (shouldLog('info')) {
      console.log(chalk.green(`[${timestamp()}] ✓`), message, ...args);
    }
  },

  warn(message: string, ...args: unknown[]): void {
    if (shouldLog('warn')) {
      console.log(chalk.yellow(`[${timestamp()}] ⚠`), message, ...args);
    }
  },

  error(message: string, ...args: unknown[]): void {
    if (shouldLog('error')) {
      console.error(chalk.red(`[${timestamp()}] ✗`), message, ...args);
    }
  },

  step(index: number, total: number, message: string): void {
    if (shouldLog('info')) {
      console.log(chalk.cyan(`[${timestamp()}] [${index}/${total}]`), message);
    }
  },

  section(title: string): void {
    if (shouldLog('info')) {
      console.log();
      console.log(chalk.bold.underline(title));
    }
  },

  json(data: unknown): void {
    if (shouldLog('debug')) {
      console.log(JSON.stringify(data, null, 2));
    }
  },

  table(data: Record<string, string | number | boolean | undefined>[]): void {
    if (shouldLog('info')) {
      console.table(data);
    }
  },

  divider(): void {
    if (shouldLog('info')) {
      console.log(chalk.gray('─'.repeat(60)));
    }
  },
};
