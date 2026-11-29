import z from '@deepseek-ai/schemastery'
import { DEFAULT_PROFILE_ID } from '../profiles.js'

/** Keys that identify a JSON payload envelope coming back from the model. */
export const PAYLOAD_ENVELOPE_KEYS = new Set(['prompt', 'command', 'references'])

const CustomProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  provider: z.string().min(1),
  model: z.string().min(1),
  temperature: z.number().min(0).max(2),
  reasoningEffort: z.string(),
  prompt: z.string().min(1).max(65536),
})

export const ConfigSchema = z.object({
  maxInputBytes: z.number().step(1).min(1).default(32768),
  maxOutputTokens: z.number().step(1).min(1).default(8192),
  maxOutputBytes: z.number().step(1).min(1).default(65536),
  timeoutMs: z.number().step(1).min(1).max(2147483647).default(180000),
  activeProfile: z.string().min(1).default(DEFAULT_PROFILE_ID).volatile(),
  profiles: z.array(CustomProfileSchema).default([]).volatile(),
})
