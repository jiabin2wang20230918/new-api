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
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { formatTimestampToDate } from '@/lib/format'

import { REMOTE_TERMINAL_TOKEN_STATES } from '../constants'
import type { RemoteTerminalTokenSummary } from '../types'

// Shows whether the assignee holds a usable remote terminal token; empty for
// unassigned boards.
export function RemoteBoardTerminalTokenCell(props: {
  summary?: RemoteTerminalTokenSummary | null
}) {
  const { t } = useTranslation()
  if (!props.summary) {
    return <span className='text-muted-foreground text-sm'>-</span>
  }
  const state = REMOTE_TERMINAL_TOKEN_STATES[props.summary.status]
  if (!state) return null
  let detail = ''
  if (props.summary.status === 'active') {
    detail =
      props.summary.expires_at > 0
        ? t('Until {{time}}', {
            time: formatTimestampToDate(props.summary.expires_at),
          })
        : t('Never expires')
  }
  return (
    <div className='flex flex-col items-start gap-0.5'>
      <StatusBadge
        label={t(state.labelKey)}
        variant={state.variant}
        copyable={false}
        className='-ml-1.5'
      />
      {detail && (
        <span className='text-muted-foreground font-mono text-xs'>
          {detail}
        </span>
      )}
    </div>
  )
}
