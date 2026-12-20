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
