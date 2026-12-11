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
import { KeyRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { StatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { TitledCard } from '@/components/ui/titled-card'
import { createServerError } from '@/lib/server-error-message'

import { getRemoteTicketKey } from '../api'
import { REMOTE_TICKET_KEY_QUERY_KEY } from '../constants'

export function RemoteTicketKeyCard() {
  const { t } = useTranslation()
  const { data, isLoading } = useQuery({
    queryKey: REMOTE_TICKET_KEY_QUERY_KEY,
    queryFn: async () => {
      const result = await getRemoteTicketKey()
      if (!result.success || !result.data) {
        throw createServerError(result, t('Failed to load ticket signing key'))
      }
      return result.data
    },
  })

  const details = [
    { label: t('Issuer'), value: data?.issuer },
    { label: t('Audience'), value: data?.audience },
    { label: t('Gateway URL'), value: data?.gateway_url },
    {
      label: t('Ticket TTL'),
      value: data ? t('{{count}} seconds', { count: data.ttl_seconds }) : '',
    },
  ]

  return (
    <TitledCard
      title={t('Remote session ticket key')}
      description={t(
        'Give this public key to the remote gateway so it can verify session tickets.'
      )}
      icon={<KeyRound />}
      disableHoverEffect
      className='shrink-0'
      headerClassName='p-3 !pb-3 sm:p-4 sm:!pb-4'
      titleClassName='text-base sm:text-base'
      contentClassName='p-3 sm:p-4'
      action={
        data ? (
          <StatusBadge
            label={data.configured ? t('Configured') : t('Not configured')}
            variant={data.configured ? 'success' : 'warning'}
            copyable={false}
          />
        ) : null
      }
    >
      {isLoading ? (
        <Skeleton className='h-16 w-full' />
      ) : (
        <div className='flex flex-col gap-3'>
          <div className='flex min-w-0 items-center gap-2'>
            <span className='text-muted-foreground shrink-0 text-sm'>
              {t('Public key')}
            </span>
            {data?.public_key ? (
              <>
                <code className='bg-muted min-w-0 flex-1 truncate rounded px-2 py-1 font-mono text-xs'>
                  {data.public_key}
                </code>
                <CopyButton
                  value={data.public_key}
                  size='sm'
                  variant='outline'
                  aria-label={t('Copy public key')}
                />
              </>
            ) : (
              <span className='text-muted-foreground text-sm'>-</span>
            )}
          </div>
          <dl className='grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2 lg:grid-cols-4'>
            {details.map((item) => (
              <div key={item.label} className='flex min-w-0 gap-2'>
                <dt className='text-muted-foreground shrink-0'>{item.label}</dt>
                <dd className='min-w-0 truncate font-mono'>
                  {item.value || '-'}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </TitledCard>
  )
}
