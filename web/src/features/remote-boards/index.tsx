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
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'

import { RemoteBoardsDialogs } from './components/remote-boards-dialogs'
import {
  RemoteBoardsProvider,
  useRemoteBoards,
} from './components/remote-boards-provider'
import { RemoteBoardsTable } from './components/remote-boards-table'
import { RemoteTicketKeyCard } from './components/remote-ticket-key-card'

function RegisterBoardButton() {
  const { t } = useTranslation()
  const { setOpen, setCurrentRow, setCreateBoardId } = useRemoteBoards()
  return (
    <Button
      size='sm'
      onClick={() => {
        setCurrentRow(null)
        setCreateBoardId('')
        setOpen('create')
      }}
    >
      <Plus className='h-4 w-4' />
      {t('Register board')}
    </Button>
  )
}

export function RemoteBoards() {
  const { t } = useTranslation()
  return (
    <RemoteBoardsProvider>
      <SectionPageLayout fixedContent>
        <SectionPageLayout.Title>{t('Remote boards')}</SectionPageLayout.Title>
        <SectionPageLayout.Actions>
          <RegisterBoardButton />
        </SectionPageLayout.Actions>
        <SectionPageLayout.Content>
          <div className='flex h-full min-h-0 flex-col gap-3'>
            <RemoteTicketKeyCard />
            <div className='min-h-0 flex-1'>
              <RemoteBoardsTable />
            </div>
          </div>
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <RemoteBoardsDialogs />
    </RemoteBoardsProvider>
  )
}
