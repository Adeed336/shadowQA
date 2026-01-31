/**
 * Redaction utilities to remove sensitive data before LLM calls or logging
 */

/**
 * Patterns to redact from text
 */
const REDACTION_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  // Authorization headers
  { pattern: /Authorization:\s*Bearer\s+[^\s"'\]]+/gi, replacement: 'Authorization: Bearer [REDACTED]' },
  { pattern: /Authorization:\s*Basic\s+[^\s"'\]]+/gi, replacement: 'Authorization: Basic [REDACTED]' },
  
  // Common auth tokens
  { pattern: /token[=:]\s*["']?[A-Za-z0-9_\-\.]+["']?/gi, replacement: 'token=[REDACTED]' },
  { pattern: /api[_-]?key[=:]\s*["']?[A-Za-z0-9_\-\.]+["']?/gi, replacement: 'api_key=[REDACTED]' },
  { pattern: /secret[=:]\s*["']?[A-Za-z0-9_\-\.]+["']?/gi, replacement: 'secret=[REDACTED]' },
  
  // JWT tokens (rough pattern)
  { pattern: /eyJ[A-Za-z0-9_-]*\.eyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]*/g, replacement: '[JWT_REDACTED]' },
  
  // Email addresses
  { pattern: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, replacement: '[EMAIL_REDACTED]' },
  
  // Password fields in various formats
  { pattern: /password[=:]\s*["']?[^"'\s&]+["']?/gi, replacement: 'password=[REDACTED]' },
  { pattern: /"password"\s*:\s*"[^"]+"/gi, replacement: '"password": "[REDACTED]"' },
  
  // Cookie values
  { pattern: /Cookie:\s*[^\r\n]+/gi, replacement: 'Cookie: [REDACTED]' },
  { pattern: /Set-Cookie:\s*[^\r\n]+/gi, replacement: 'Set-Cookie: [REDACTED]' },
  
  // Session tokens
  { pattern: /session[_-]?id[=:]\s*["']?[A-Za-z0-9_\-\.]+["']?/gi, replacement: 'session_id=[REDACTED]' },
  { pattern: /csrf[_-]?token[=:]\s*["']?[A-Za-z0-9_\-\.]+["']?/gi, replacement: 'csrf_token=[REDACTED]' },
  
  // AWS credentials
  { pattern: /AKIA[A-Z0-9]{16}/g, replacement: '[AWS_KEY_REDACTED]' },
  
  // URL params with sensitive names
  { pattern: /(\?|&)(access_token|refresh_token|auth_token|apikey|api_key|secret|password)=[^&\s]+/gi, 
    replacement: '$1$2=[REDACTED]' },
];

/**
 * Environment variable names to never log values for
 */
const SENSITIVE_ENV_VARS = new Set([
  'OPENAI_API_KEY',
  'LINEAR_API_KEY',
  'STAGING_USER_PASSWORD',
  'STAGING_USER_EMAIL',
  'AWS_SECRET_ACCESS_KEY',
  'DATABASE_URL',
  'DATABASE_PASSWORD',
]);

/**
 * Redact sensitive information from text
 */
export function redactText(text: string): string {
  let redacted = text;
  for (const { pattern, replacement } of REDACTION_PATTERNS) {
    redacted = redacted.replace(pattern, replacement);
  }
  return redacted;
}

/**
 * Redact sensitive values from an object (deep)
 */
export function redactObject<T extends Record<string, unknown>>(obj: T): T {
  const redacted: Record<string, unknown> = {};
  
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    
    // Check if key suggests sensitive data
    if (
      lowerKey.includes('password') ||
      lowerKey.includes('secret') ||
      lowerKey.includes('token') ||
      lowerKey.includes('authorization') ||
      lowerKey.includes('cookie') ||
      lowerKey.includes('apikey') ||
      lowerKey.includes('api_key')
    ) {
      redacted[key] = '[REDACTED]';
    } else if (typeof value === 'string') {
      redacted[key] = redactText(value);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      redacted[key] = redactObject(value as Record<string, unknown>);
    } else if (Array.isArray(value)) {
      redacted[key] = value.map(item => {
        if (typeof item === 'string') {
          return redactText(item);
        } else if (item && typeof item === 'object') {
          return redactObject(item as Record<string, unknown>);
        }
        return item;
      });
    } else {
      redacted[key] = value;
    }
  }
  
  return redacted as T;
}

/**
 * Redact URL parameters
 */
export function redactUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const sensitiveParams = [
      'token', 'access_token', 'refresh_token', 'auth_token',
      'apikey', 'api_key', 'secret', 'password', 'key', 'session'
    ];
    
    for (const param of sensitiveParams) {
      if (parsed.searchParams.has(param)) {
        parsed.searchParams.set(param, '[REDACTED]');
      }
    }
    
    return parsed.toString();
  } catch {
    // If URL parsing fails, apply text redaction
    return redactText(url);
  }
}

/**
 * Redact headers object
 */
export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const sensitiveHeaders = [
    'authorization', 'cookie', 'set-cookie', 'x-api-key',
    'x-auth-token', 'x-csrf-token', 'x-access-token'
  ];
  
  const redacted: Record<string, string> = {};
  
  for (const [key, value] of Object.entries(headers)) {
    if (sensitiveHeaders.includes(key.toLowerCase())) {
      redacted[key] = '[REDACTED]';
    } else {
      redacted[key] = redactText(value);
    }
  }
  
  return redacted;
}

/**
 * Check if an environment variable is sensitive
 */
export function isSensitiveEnvVar(name: string): boolean {
  return SENSITIVE_ENV_VARS.has(name);
}

/**
 * Get environment variable value, redacted if sensitive
 */
export function getRedactedEnvDisplay(name: string): string {
  const value = process.env[name];
  if (!value) return '(not set)';
  if (isSensitiveEnvVar(name)) return '****' + value.slice(-4);
  return value;
}

/**
 * Create a safe summary of request/response for LLM
 */
export interface NetworkRequestSummary {
  method: string;
  url: string;
  status: number;
  statusText: string;
  timing?: number;
  error?: string;
}

export function createSafeNetworkSummary(
  method: string,
  url: string,
  status: number,
  statusText: string,
  timing?: number,
  error?: string
): NetworkRequestSummary {
  return {
    method,
    url: redactUrl(url),
    status,
    statusText,
    timing,
    error: error ? redactText(error) : undefined,
  };
}

/**
 * Create safe console message summary
 */
export interface ConsoleSummary {
  type: 'log' | 'warn' | 'error' | 'info';
  message: string;
}

export function createSafeConsoleSummary(
  type: 'log' | 'warn' | 'error' | 'info',
  message: string
): ConsoleSummary {
  return {
    type,
    message: redactText(message.substring(0, 500)), // Truncate long messages
  };
}
