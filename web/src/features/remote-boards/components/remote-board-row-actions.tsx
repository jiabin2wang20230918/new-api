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
import {
  Edit,
  KeyRound,
  Power,
  PowerOff,
  UserMinus,
  UserPlus,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { DataTableRowActionMenu } from '@/components/data-table'
import { Button } from '@/components/ui/button'
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

import { REMOTE_BOARD_STATUS } from '../constants'
import type { RemoteBoard, RemoteBoardsDialogType } from '../types'
import { useRemoteBoards } from './remote-boards-provider'

export function RemoteBoardRowActions(props: { board: RemoteBoard }) {
  const { t } = useTranslation()
  const { setOpen, setCurrentRow } = useRemoteBoards()
  const isActive = props.board.status === REMOTE_BOARD_STATUS.ACTIVE
  const isAssigned = props.board.assigned_user_id > 0

  const openDialog = (type: RemoteBoardsDialogType) => {
    setCurrentRow(props.board)
    setOpen(type)
  }

  return (
    <div className='-ml-1.5 flex items-center gap-1'>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant='ghost'
              size='icon-sm'
              onClick={() => openDialog('update')}
              aria-label={t('Edit')}
            />
          }
        >
          <Edit />
        </TooltipTrigger>
        <TooltipContent>{t('Edit')}</TooltipContent>
      </Tooltip>

      <DataTableRowActionMenu ariaLabel={t('Open menu')} modal={false}>
        {isAssigned && (
          <DropdownMenuItem onClick={() => openDialog('terminal-token')}>
            {t('Terminal token')}
            <DropdownMenuShortcut>
              <KeyRound size={16} />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {isAssigned ? (
          <DropdownMenuItem onClick={() => openDialog('unassign')}>
            {t('Unassign user')}
            <DropdownMenuShortcut>
              <UserMinus size={16} />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={!isActive}
            onClick={() => openDialog('assign')}
          >
            {t('Assign user')}
            <DropdownMenuShortcut>
              <UserPlus size={16} />
            </DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => openDialog('toggle-status')}
          className={
            isActive ? 'text-destructive focus:text-destructive' : undefined
          }
        >
          {isActive ? t('Disable') : t('Enable')}
          <DropdownMenuShortcut>
            {isActive ? <PowerOff size={16} /> : <Power size={16} />}
          </DropdownMenuShortcut>
        </DropdownMenuItem>
      </DataTableRowActionMenu>
    </div>
  )
}
