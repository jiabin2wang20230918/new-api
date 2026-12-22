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
import type { StatusBadgeProps } from '@/components/status-badge'

import type { RemoteTerminalTokenState } from './types'

export const REMOTE_BOARDS_QUERY_KEY = ['remote-boards'] as const
export const REMOTE_TICKET_KEY_QUERY_KEY = ['remote-ticket-key'] as const

export const REMOTE_BOARD_STATUS = {
  ACTIVE: 1,
  DISABLED: 2,
} as const

// labelKey values are i18n keys; use t(config.labelKey) in components
export const REMOTE_BOARD_STATUSES: Record<
  number,
  Pick<StatusBadgeProps, 'variant'> & { labelKey: string }
> = {
  [REMOTE_BOARD_STATUS.ACTIVE]: { labelKey: 'Active', variant: 'success' },
  [REMOTE_BOARD_STATUS.DISABLED]: { labelKey: 'Disabled', variant: 'neutral' },
}

export const REMOTE_TERMINAL_TOKEN_QUERY_KEY = [
  'remote-terminal-token',
] as const

// labelKey values are i18n keys; use t(config.labelKey) in components
export const REMOTE_TERMINAL_TOKEN_STATES: Record<
  RemoteTerminalTokenState,
  Pick<StatusBadgeProps, 'variant'> & { labelKey: string }
> = {
  active: { labelKey: 'Valid', variant: 'success' },
  expired: { labelKey: 'Expired', variant: 'warning' },
  none: { labelKey: 'No token', variant: 'neutral' },
}

// Expiry presets offered when issuing a terminal token; values follow the
// access token presets so resolveAccessTokenExpiry can convert them.
export const REMOTE_TERMINAL_TOKEN_EXPIRY_OPTIONS = [
  { value: '30d', labelKey: '30 days' },
  { value: '90d', labelKey: '90 days' },
  { value: '180d', labelKey: '180 days' },
  { value: '1y', labelKey: '1 year' },
  { value: 'never', labelKey: 'Never expires' },
] as const

export type RemoteTerminalTokenExpiry =
  (typeof REMOTE_TERMINAL_TOKEN_EXPIRY_OPTIONS)[number]['value']

// How often the board list re-checks the gateway's live connection state.
export const REMOTE_BOARDS_REFETCH_INTERVAL_MS = 30_000

export const REMOTE_GATEWAY_STATUS = {
  OK: 'ok',
  UNCONFIGURED: 'unconfigured',
  UNREACHABLE: 'unreachable',
} as const

export const REMOTE_BOARD_VALIDATION = {
  BOARD_ID_MAX_LENGTH: 64,
  BOARD_ID_PATTERN: /^[A-Za-z0-9._-]+$/,
  NAME_MAX_LENGTH: 64,
} as const
