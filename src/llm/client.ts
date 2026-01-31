/**
 * OpenAI client wrapper with structured output support
 */

import OpenAI from 'openai';
import { getEnvConfig } from '../config/types.js';
import { logger } from '../utils/logger.js';
import { redactText } from '../security/redaction.js';

let client: OpenAI | null = null;

/**
 * Get or create OpenAI client
 */
export function getOpenAIClient(): OpenAI {
  if (client) return client;
  
  const envConfig = getEnvConfig();
  
  if (!envConfig.openaiApiKey) {
    throw new Error('OPENAI_API_KEY environment variable is required');
  }
  
  client = new OpenAI({
    apiKey: envConfig.openaiApiKey,
  });
  
  return client;
}

/**
 * Check if LLM is available
 */
export function isLLMAvailable(): boolean {
  const envConfig = getEnvConfig();
  return !!envConfig.openaiApiKey;
}

/**
 * Options for LLM completion
 */
export interface CompletionOptions {
  systemPrompt: string;
  userPrompt: string;
  jsonSchema: {
    name: string;
    strict: boolean;
    schema: Record<string, unknown>;
  };
  maxTokens?: number;
}

/**
 * Result of LLM completion
 */
export interface CompletionResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  rawResponse?: string;
}

/**
 * Make a completion request with structured output
 */
export async function makeStructuredCompletion<T>(
  options: CompletionOptions
): Promise<CompletionResult<T>> {
  const envConfig = getEnvConfig();
  
  if (!isLLMAvailable()) {
    return {
      success: false,
      error: 'OPENAI_API_KEY not configured',
    };
  }
  
  const openai = getOpenAIClient();
  
  try {
    logger.debug(`Making LLM request with model: ${envConfig.llmModel}`);
    
    const response = await openai.chat.completions.create({
      model: envConfig.llmModel,
      messages: [
        { role: 'system', content: options.systemPrompt },
        { role: 'user', content: options.userPrompt },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: options.jsonSchema,
      },
      max_tokens: options.maxTokens || 4096,
      temperature: 0.2, // Lower temperature for more consistent structured output
    });
    
    const content = response.choices[0]?.message?.content;
    
    if (!content) {
      return {
        success: false,
        error: 'Empty response from LLM',
      };
    }
    
    try {
      const parsed = JSON.parse(content) as T;
      return {
        success: true,
        data: parsed,
        rawResponse: content,
      };
    } catch (parseError) {
      return {
        success: false,
        error: `Failed to parse LLM response: ${parseError instanceof Error ? parseError.message : 'Unknown error'}`,
        rawResponse: content,
      };
    }
    
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`LLM request failed: ${redactText(errorMessage)}`);
    
    return {
      success: false,
      error: `LLM request failed: ${redactText(errorMessage)}`,
    };
  }
}

/**
 * Test LLM connectivity
 */
export async function testLLMConnection(): Promise<{ connected: boolean; error?: string }> {
  if (!isLLMAvailable()) {
    return { connected: false, error: 'OPENAI_API_KEY not configured' };
  }
  
  try {
    const openai = getOpenAIClient();
    const envConfig = getEnvConfig();
    
    await openai.chat.completions.create({
      model: envConfig.llmModel,
      messages: [{ role: 'user', content: 'test' }],
      max_tokens: 5,
    });
    
    return { connected: true };
  } catch (error) {
    return {
      connected: false,
      error: error instanceof Error ? redactText(error.message) : 'Unknown error',
    };
  }
}
