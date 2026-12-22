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
import { useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Spinner } from '@/components/ui/spinner'
import { useDebounce } from '@/hooks/use-debounce'
import { createServerError } from '@/lib/server-error-message'

import { searchRemoteBoardUsers } from '../api'
import type { RemoteBoardUser } from '../types'

const USER_STATUS_ENABLED = 1

type RemoteBoardUserPickerProps = {
  value: number | null
  onChange: (user: RemoteBoardUser | null) => void
  invalid?: boolean
}

// Searches users by username, display name or exact ID and lets the admin
// pick one. Users who already have a board cannot be picked, since a user
// holds at most one board.
export function RemoteBoardUserPicker(props: RemoteBoardUserPickerProps) {
  const { t } = useTranslation()
  const id = useId()
  const [keyword, setKeyword] = useState('')
  const debouncedKeyword = useDebounce(keyword.trim(), 300)
  const query = useQuery({
    queryKey: ['remote-board-users', debouncedKeyword],
    queryFn: async () => {
      const result = await searchRemoteBoardUsers(debouncedKeyword)
      if (!result.success) {
        throw createServerError(result, t('Failed to search users'))
      }
      return result.data ?? []
    },
    enabled: debouncedKeyword !== '',
  })
  const users = query.data ?? []

  return (
    <div className='space-y-3'>
      <div className='space-y-2'>
        <Label htmlFor={`${id}-search`}>{t('User')}</Label>
        <Input
          id={`${id}-search`}
          value={keyword}
          onChange={(event) => {
            setKeyword(event.target.value)
            props.onChange(null)
          }}
          placeholder={t('Search by username or user ID')}
          autoComplete='off'
          aria-invalid={props.invalid}
        />
      </div>
      {query.isFetching && (
        <div className='text-muted-foreground flex items-center gap-2 text-sm'>
          <Spinner />
          {t('Searching...')}
        </div>
      )}
      {!query.isFetching && debouncedKeyword !== '' && users.length === 0 && (
        <p className='text-muted-foreground text-sm'>{t('No users found')}</p>
      )}
      {users.length > 0 && (
        <RadioGroup
          value={props.value === null ? '' : String(props.value)}
          onValueChange={(value) => {
            props.onChange(
              users.find((user) => String(user.id) === value) ?? null
            )
          }}
          aria-label={t('Matching users')}
          className='max-h-60 gap-1 overflow-y-auto rounded-md border p-2'
        >
          {users.map((user) => (
            <div key={user.id} className='flex items-center gap-2 py-1'>
              <RadioGroupItem
                value={String(user.id)}
                id={`${id}-${user.id}`}
                disabled={user.board_id !== ''}
              />
              <Label
                htmlFor={`${id}-${user.id}`}
                className='flex min-w-0 flex-1 flex-wrap items-center gap-x-2 font-normal'
              >
                <span className='truncate font-medium'>{user.username}</span>
                {user.display_name && user.display_name !== user.username && (
                  <span className='text-muted-foreground truncate'>
                    {user.display_name}
                  </span>
                )}
                <span className='text-muted-foreground font-mono text-xs'>
                  #{user.id}
                </span>
                {user.status !== USER_STATUS_ENABLED && (
                  <StatusBadge
                    label={t('Disabled')}
                    variant='neutral'
                    copyable={false}
                  />
                )}
                {user.board_id !== '' && (
                  <span className='text-muted-foreground text-xs'>
                    {t('Already assigned to {{board}}', {
                      board: user.board_id,
                    })}
                  </span>
                )}
              </Label>
            </div>
          ))}
        </RadioGroup>
      )}
    </div>
  )
}
