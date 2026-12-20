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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { toIntlLocale } from '@/i18n/languages'
import { formatTimestampRelative, formatTimestampToDate } from '@/lib/format'

import { REMOTE_GATEWAY_STATUS } from '../constants'
import type { RemoteBoard, RemoteGatewayStatus } from '../types'

type RemoteBoardConnectionCellProps = {
  board: RemoteBoard
  gatewayStatus?: RemoteGatewayStatus
}

// Live gateway connection of a registered board; unrelated to the
// administrative Active/Disabled status.
export function RemoteBoardConnectionCell(
  props: RemoteBoardConnectionCellProps
) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const board = props.board

  if (
    props.gatewayStatus !== REMOTE_GATEWAY_STATUS.OK ||
    board.online === null ||
    board.online === undefined
  ) {
    const reason =
      props.gatewayStatus === REMOTE_GATEWAY_STATUS.UNCONFIGURED
        ? t('The remote gateway internal API is not configured.')
        : t('The remote gateway could not be reached.')
    return (
      <Tooltip>
        <TooltipTrigger render={<span tabIndex={0} className='-ml-1.5' />}>
          <StatusBadge
            label={t('Unknown')}
            variant='warning'
            copyable={false}
            title={undefined}
          />
        </TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    )
  }

  if (!board.online) {
    return (
      <StatusBadge
        label={t('Offline')}
        variant='neutral'
        copyable={false}
        className='-ml-1.5'
      />
    )
  }

  const connectedAt = board.connected_at ?? 0
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className='-ml-1.5 inline-flex items-center gap-1.5'
          />
        }
      >
        <StatusBadge
          label={t('Online')}
          variant='success'
          copyable={false}
          title={undefined}
        />
        <span className='text-muted-foreground text-xs tabular-nums'>
          {t('Sessions: {{count}}', { count: board.active_sessions ?? 0 })}
        </span>
      </TooltipTrigger>
      <TooltipContent>
        <div className='grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs'>
          <span>{t('Connected')}</span>
          <span className='tabular-nums'>
            {connectedAt > 0
              ? `${formatTimestampRelative(connectedAt, 'seconds', locale)} (${formatTimestampToDate(connectedAt)})`
              : '-'}
          </span>
          <span>{t('Remote address')}</span>
          <span className='font-mono'>{board.remote_addr || '-'}</span>
          <span>{t('Active sessions')}</span>
          <span className='tabular-nums'>{board.active_sessions ?? 0}</span>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
