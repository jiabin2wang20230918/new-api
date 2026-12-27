/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
/**
 * Home page constants
 * All hardcoded data for home page sections
 */
import { type TFunction } from 'i18next'

// Layout - Main base classes
export const MAIN_BASE_CLASSES = 'bg-background text-foreground w-full'

// Hero section - AI Applications (Left side)
export const AI_APPLICATIONS = [
  'LobeHub.Color',
  'Dify.Color',
  'OpenWebUI',
  'Cline',
] as const

// Hero section - AI Models (Right side)
export const AI_MODELS = [
  'Qwen.Color',
  'DeepSeek.Color',
  'Doubao.Color',
  'OpenAI',
  'Claude.Color',
  'Gemini.Color',
] as const

// Hero section - Gateway Features
export const GATEWAY_FEATURES = [
  'Cost Tracking',
  'Model Access',
  'Guardrails',
  'Observability',
  'Budgets',
  'Load Balancing',
  'Rate Limiting',
  'Token Mgmt',
  'Prompt Caching',
  'Pass-Through',
] as const

// Example model vendors featured on the home page (not an exhaustive list;
// more vendors may be added). `icon` is a LobeHub
// icon name rendered through getLobeIcon; `description` is an i18n key.
export const TOP_MODEL_VENDORS = [
  {
    id: 'openai',
    vendor: 'OpenAI',
    model: 'GPT',
    icon: 'OpenAI',
    description:
      'Official GPT models, called through TokenLink with direct access from China.',
  },
  {
    id: 'google',
    vendor: 'Google',
    model: 'Gemini',
    icon: 'Gemini.Color',
    description: 'Official Gemini models, called through official channels.',
  },
  {
    id: 'anthropic',
    vendor: 'Anthropic',
    model: 'Claude',
    icon: 'Claude.Color',
    description: 'Official Claude models, ready to use with Claude Code.',
  },
] as const

export function getGatewayFeatures(t: TFunction) {
  return GATEWAY_FEATURES.map((feature) => t(feature))
}
