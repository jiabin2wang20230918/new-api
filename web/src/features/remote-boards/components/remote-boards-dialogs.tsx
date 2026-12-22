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
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { createServerError } from '@/lib/server-error-message'

import { unassignRemoteBoardUser, updateRemoteBoard } from '../api'
import { REMOTE_BOARD_STATUS, REMOTE_BOARDS_QUERY_KEY } from '../constants'
import type { RemoteBoard } from '../types'
import { RemoteBoardAssignDialog } from './remote-board-assign-dialog'
import { RemoteBoardMutateDrawer } from './remote-board-mutate-drawer'
import { useRemoteBoards } from './remote-boards-provider'
import { RemoteTerminalTokenDialog } from './remote-terminal-token-dialog'

export function RemoteBoardsDialogs() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const { open, setOpen, currentRow, createBoardId } = useRemoteBoards()
  const isUpdate = open === 'update'
  const isActive = currentRow?.status === REMOTE_BOARD_STATUS.ACTIVE

  const closeOnDismiss = (isOpen: boolean) => {
    if (!isOpen) setOpen(null)
  }

  const unassignMutation = useMutation({
    mutationFn: async (board: RemoteBoard) => {
      const result = await unassignRemoteBoardUser(board.assigned_user_id)
      if (!result.success) {
        throw createServerError(result, t('Failed to unassign user'))
      }
    },
    onSuccess: async () => {
      toast.success(t('User unassigned'))
      setOpen(null)
      await queryClient.invalidateQueries({ queryKey: REMOTE_BOARDS_QUERY_KEY })
    },
  })

  const toggleStatusMutation = useMutation({
    mutationFn: async (board: RemoteBoard) => {
      const nextStatus =
        board.status === REMOTE_BOARD_STATUS.ACTIVE
          ? REMOTE_BOARD_STATUS.DISABLED
          : REMOTE_BOARD_STATUS.ACTIVE
      const result = await updateRemoteBoard(board.board_id, {
        name: board.name,
        remark: board.remark,
        device_public_key: board.device_public_key,
        status: nextStatus,
      })
      if (!result.success) {
        throw createServerError(result, t('Failed to update board'))
      }
      return nextStatus
    },
    onSuccess: async (nextStatus) => {
      toast.success(
        nextStatus === REMOTE_BOARD_STATUS.ACTIVE
          ? t('Board enabled')
          : t('Board disabled')
      )
      setOpen(null)
      await queryClient.invalidateQueries({ queryKey: REMOTE_BOARDS_QUERY_KEY })
    },
  })

  return (
    <>
      <RemoteBoardMutateDrawer
        open={open === 'create' || isUpdate}
        onOpenChange={closeOnDismiss}
        currentRow={isUpdate ? (currentRow ?? undefined) : undefined}
        initialBoardId={createBoardId}
      />
      <RemoteBoardAssignDialog
        open={open === 'assign'}
        onOpenChange={closeOnDismiss}
        board={currentRow}
      />
      <RemoteTerminalTokenDialog
        open={open === 'terminal-token'}
        onOpenChange={closeOnDismiss}
        board={currentRow}
      />
      <ConfirmDialog
        destructive
        open={open === 'unassign'}
        onOpenChange={closeOnDismiss}
        isLoading={unassignMutation.isPending}
        className='max-w-md'
        title={t('Unassign user?')}
        desc={t('User {{user}} will be unassigned from board {{board}}.', {
          user: currentRow
            ? `${currentRow.assigned_username} #${currentRow.assigned_user_id}`
            : '',
          board: currentRow?.board_id ?? '',
        })}
        confirmText={t('Unassign')}
        handleConfirm={() => {
          if (currentRow) unassignMutation.mutate(currentRow)
        }}
      />
      <ConfirmDialog
        destructive={isActive}
        open={open === 'toggle-status'}
        onOpenChange={closeOnDismiss}
        isLoading={toggleStatusMutation.isPending}
        className='max-w-md'
        title={isActive ? t('Disable board?') : t('Enable board?')}
        desc={
          isActive
            ? t('Board {{board}} will be disabled.', {
                board: currentRow?.board_id ?? '',
              })
            : t('Board {{board}} will be enabled.', {
                board: currentRow?.board_id ?? '',
              })
        }
        confirmText={isActive ? t('Disable') : t('Enable')}
        handleConfirm={() => {
          if (currentRow) toggleStatusMutation.mutate(currentRow)
        }}
      />
    </>
  )
}
