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

import type { RemoteTerminalToken } from '../types'

// Lists terminal tokens by name and last four characters only; the full
// token is never available after it was issued.
export function RemoteTerminalTokenList(props: {
  tokens: RemoteTerminalToken[]
}) {
  const { t } = useTranslation()
  if (props.tokens.length === 0) {
    return (
      <p className='text-muted-foreground text-sm'>
        {t('This user has no remote terminal token.')}
      </p>
    )
  }
  return (
    <ul
      className='divide-y rounded-md border'
      aria-label={t('Terminal tokens')}
    >
      {props.tokens.map((token) => (
        <li key={token.id} className='space-y-1 px-3 py-2 text-sm'>
          <div className='flex flex-wrap items-center gap-2'>
            <span className='font-medium'>{token.name}</span>
            <span className='text-muted-foreground font-mono text-xs'>
              nap_…{token.token_hint}
            </span>
            {token.expired && (
              <StatusBadge
                label={t('Expired')}
                variant='warning'
                copyable={false}
              />
            )}
          </div>
          <dl className='text-muted-foreground grid grid-cols-[auto_1fr] gap-x-3 text-xs'>
            <dt>{t('Created')}</dt>
            <dd className='font-mono'>
              {formatTimestampToDate(token.created_at)}
            </dd>
            <dt>{t('Expires')}</dt>
            <dd className='font-mono'>
              {token.expires_at > 0
                ? formatTimestampToDate(token.expires_at)
                : t('Never expires')}
            </dd>
            <dt>{t('Last used')}</dt>
            <dd className='font-mono'>
              {token.last_used_at > 0
                ? `${formatTimestampToDate(token.last_used_at)} ${token.last_used_ip}`
                : t('Never used')}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  )
}
