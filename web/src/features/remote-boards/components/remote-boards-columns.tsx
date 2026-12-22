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
import type { ColumnDef } from '@tanstack/react-table'
import { useTranslation } from 'react-i18next'

import { TruncatedCell } from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import { formatTimestampToDate } from '@/lib/format'

import { REMOTE_BOARD_STATUSES } from '../constants'
import type { RemoteBoard, RemoteGatewayStatus } from '../types'
import { RemoteBoardConnectionCell } from './remote-board-connection-cell'
import { RemoteBoardRowActions } from './remote-board-row-actions'
import { RemoteBoardTerminalTokenCell } from './remote-board-terminal-token-cell'

export function useRemoteBoardsColumns(
  gatewayStatus?: RemoteGatewayStatus
): ColumnDef<RemoteBoard>[] {
  const { t } = useTranslation()
  return [
    {
      accessorKey: 'board_id',
      header: t('Board ID'),
      meta: { mobileTitle: true },
      cell: ({ row }) => (
        <span className='font-mono text-sm font-medium'>
          {row.original.board_id}
        </span>
      ),
      size: 180,
    },
    {
      accessorKey: 'name',
      header: t('Name'),
      cell: ({ row }) => <span>{row.original.name}</span>,
      size: 180,
    },
    {
      accessorKey: 'status',
      header: t('Status'),
      meta: { mobileBadge: true },
      cell: ({ row }) => {
        const config = REMOTE_BOARD_STATUSES[row.original.status]
        if (!config) return null
        return (
          <StatusBadge
            label={t(config.labelKey)}
            variant={config.variant}
            copyable={false}
            className='-ml-1.5'
          />
        )
      },
      size: 110,
    },
    {
      id: 'connection',
      header: t('Connection'),
      cell: ({ row }) => (
        <RemoteBoardConnectionCell
          board={row.original}
          gatewayStatus={gatewayStatus}
        />
      ),
      size: 170,
    },
    {
      id: 'assigned_user',
      header: t('Assigned user'),
      cell: ({ row }) => {
        const board = row.original
        if (board.assigned_user_id <= 0) {
          return (
            <span className='text-muted-foreground text-sm'>
              {t('Unassigned')}
            </span>
          )
        }
        return (
          <span className='text-sm'>
            {board.assigned_username || t('User')}{' '}
            <span className='text-muted-foreground font-mono'>
              #{board.assigned_user_id}
            </span>
          </span>
        )
      },
      size: 180,
    },
    {
      id: 'terminal_token',
      header: t('Terminal token'),
      cell: ({ row }) => (
        <RemoteBoardTerminalTokenCell summary={row.original.terminal_token} />
      ),
      size: 170,
    },
    {
      accessorKey: 'remark',
      header: t('Remark'),
      meta: { mobileHidden: true },
      cell: ({ row }) =>
        row.original.remark ? (
          <TruncatedCell className='text-sm'>
            {row.original.remark}
          </TruncatedCell>
        ) : (
          <span className='text-muted-foreground text-sm'>-</span>
        ),
      size: 200,
    },
    {
      accessorKey: 'updated_time',
      header: t('Updated'),
      meta: { mobileHidden: true },
      cell: ({ row }) => (
        <div className='min-w-[160px] font-mono text-sm'>
          {formatTimestampToDate(row.original.updated_time)}
        </div>
      ),
      size: 180,
    },
    {
      id: 'actions',
      header: () => t('Actions'),
      cell: ({ row }) => <RemoteBoardRowActions board={row.original} />,
      meta: { pinned: 'right' as const },
    },
  ]
}
