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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import * as React from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { StaticDataTable } from '@/components/data-table/static/static-data-table'
import { StaticRowActions } from '@/components/data-table/static/static-row-actions'
import { PasswordInput } from '@/components/password-input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { handleServerError } from '@/lib/handle-server-error'

import { EpayChannelDialog } from './epay-channel-dialog'
import {
  PaymentChannelLimitFields,
  validatePaymentChannelLimits,
} from './payment-channel-fields'
import {
  BEPUSDT_TRADE_TYPES,
  type BepusdtChannelConfig,
  type BepusdtConfig,
  type EpayChannelConfig,
  getPaymentChannelSettings,
  newEpayChannel,
  updatePaymentChannelSettings,
  withAllBepusdtChannels,
} from './payment-channels-api'

const PAYMENT_CHANNELS_QUERY_KEY = ['system-settings', 'payment-channels']

function describeRange(channel: EpayChannelConfig, noLimit: string) {
  if (!channel.min_amount && !channel.max_amount) return noLimit
  const min = channel.min_amount ? `¥${channel.min_amount}` : '¥0'
  const max = channel.max_amount ? `¥${channel.max_amount}` : '∞'
  return `${min} – ${max}`
}

/**
 * Multi-channel Epay and BEpusdt USDT settings. They are saved through their
 * own endpoint, which keeps stored secrets when the inputs are left empty.
 */
export function PaymentChannelsSettingsSection() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: PAYMENT_CHANNELS_QUERY_KEY,
    queryFn: async () => {
      const response = await getPaymentChannelSettings()
      if (!response.success || !response.data) {
        throw new Error(response.message || 'Failed to load payment channels')
      }
      return response.data
    },
  })
  const [epayChannels, setEpayChannels] = React.useState<EpayChannelConfig[]>(
    []
  )
  const [bepusdt, setBepusdt] = React.useState<BepusdtConfig | null>(null)
  const [editing, setEditing] = React.useState<{
    channel: EpayChannelConfig
    isNew: boolean
  } | null>(null)

  React.useEffect(() => {
    if (!query.data) return
    setEpayChannels(query.data.epay_channels ?? [])
    setBepusdt({
      ...query.data.bepusdt,
      api_token: '',
      channels: withAllBepusdtChannels(query.data.bepusdt.channels ?? []),
    })
  }, [query.data])

  const mutation = useMutation({
    mutationFn: async () => {
      if (!bepusdt) return
      const response = await updatePaymentChannelSettings({
        epay_channels: epayChannels,
        bepusdt,
      })
      if (!response.success) {
        throw new Error(response.message || t('Failed to save'))
      }
      return response.data
    },
    onSuccess: (data) => {
      if (data) queryClient.setQueryData(PAYMENT_CHANNELS_QUERY_KEY, data)
      toast.success(t('Payment channels saved'))
    },
    onError: (error) => handleServerError(error, t('Failed to save')),
  })

  if (query.isLoading || !bepusdt) {
    return (
      <div className='space-y-3'>
        <Skeleton className='h-6 w-48' />
        <Skeleton className='h-32 w-full' />
      </div>
    )
  }

  const updateBepusdtChannel = (
    tradeType: string,
    patch: Partial<BepusdtChannelConfig>
  ) =>
    setBepusdt({
      ...bepusdt,
      channels: bepusdt.channels.map((channel) =>
        channel.trade_type === tradeType ? { ...channel, ...patch } : channel
      ),
    })

  const handleSave = () => {
    if (bepusdt.enabled) {
      const tokenMissing =
        !bepusdt.api_token.trim() && !bepusdt.api_token_configured
      if (!bepusdt.api_url.trim() || tokenMissing) {
        toast.error(
          t('BEpusdt needs an API URL and API token before it can be enabled')
        )
        return
      }
    }
    for (const channel of bepusdt.channels) {
      const limitError = validatePaymentChannelLimits(channel, t)
      if (limitError) {
        toast.error(`${channel.name}: ${limitError}`)
        return
      }
    }
    mutation.mutate()
  }

  return (
    <div className='space-y-8'>
      <section className='space-y-4'>
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
          <div>
            <h3 className='text-lg font-medium'>{t('Multi-channel Epay')}</h3>
            <p className='text-muted-foreground text-sm'>
              {t(
                'Enabled channels replace the single Epay gateway methods on the top-up page. Legacy orders still settle with the single gateway key.'
              )}
            </p>
          </div>
          <Button
            type='button'
            onClick={() =>
              setEditing({
                channel: newEpayChannel(epayChannels.length),
                isNew: true,
              })
            }
          >
            <Plus className='h-4 w-4' />
            {t('Add channel')}
          </Button>
        </div>
        <StaticDataTable
          data={[...epayChannels].sort((a, b) => a.sort_order - b.sort_order)}
          getRowKey={(channel) => channel.id}
          empty={epayChannels.length === 0}
          emptyContent={t('No Epay channels configured')}
          columns={[
            {
              id: 'enabled',
              header: t('Enabled'),
              cell: (channel) => (
                <Switch
                  checked={channel.enabled}
                  aria-label={t('Enable {{name}}', { name: channel.name })}
                  onCheckedChange={(enabled) =>
                    setEpayChannels(
                      epayChannels.map((item) =>
                        item.id === channel.id ? { ...item, enabled } : item
                      )
                    )
                  }
                />
              ),
            },
            {
              id: 'name',
              header: t('Name'),
              cellClassName: 'font-medium',
              cell: (channel) => channel.name,
            },
            {
              id: 'type',
              header: t('Type'),
              cell: (channel) => (
                <Badge variant='outline'>
                  {channel.channel_type === 'wxpay'
                    ? t('WeChat Pay')
                    : t('Alipay')}
                </Badge>
              ),
            },
            {
              id: 'range',
              header: t('Amount range'),
              cell: (channel) => describeRange(channel, t('No limit')),
            },
            {
              id: 'fee',
              header: t('Fee'),
              cell: (channel) =>
                channel.fee_policy === 'customer_surcharge'
                  ? `${channel.fee_rate}% + ¥${channel.fixed_fee}`
                  : t('Merchant absorbs the fee'),
            },
            {
              id: 'sort',
              header: t('Sort order'),
              cell: (channel) => channel.sort_order,
            },
            {
              id: 'actions',
              header: t('Actions'),
              className: 'text-right',
              cellClassName: 'text-right',
              cell: (channel) => (
                <StaticRowActions
                  editLabel={t('Edit')}
                  deleteLabel={t('Delete')}
                  menuLabel={t('Open menu')}
                  onEdit={() => setEditing({ channel, isNew: false })}
                  onDelete={() =>
                    setEpayChannels(
                      epayChannels.filter((item) => item.id !== channel.id)
                    )
                  }
                />
              ),
            },
          ]}
        />
      </section>

      <section className='space-y-4'>
        <div className='flex items-start justify-between gap-3'>
          <div>
            <h3 className='text-lg font-medium'>{t('BEpusdt USDT payments')}</h3>
            <p className='text-muted-foreground text-sm'>
              {t(
                'Accept USDT on TRON, BSC, and Solana through a self-hosted BEpusdt instance.'
              )}
            </p>
          </div>
          <Switch
            checked={bepusdt.enabled}
            aria-label={t('Enable BEpusdt')}
            onCheckedChange={(enabled) => setBepusdt({ ...bepusdt, enabled })}
          />
        </div>
        <div className='grid gap-4 sm:grid-cols-2'>
          <div className='space-y-2'>
            <Label htmlFor='bepusdt-api-url'>{t('API URL')}</Label>
            <Input
              id='bepusdt-api-url'
              value={bepusdt.api_url}
              placeholder='http://bepusdt:8080'
              onChange={(event) =>
                setBepusdt({ ...bepusdt, api_url: event.target.value })
              }
            />
          </div>
          <div className='space-y-2'>
            <Label htmlFor='bepusdt-api-token'>{t('API token')}</Label>
            <PasswordInput
              id='bepusdt-api-token'
              autoComplete='new-password'
              value={bepusdt.api_token}
              placeholder={
                bepusdt.api_token_configured
                  ? t('Configured. Leave empty to keep the current token')
                  : t('Enter the BEpusdt API token')
              }
              onChange={(event) =>
                setBepusdt({ ...bepusdt, api_token: event.target.value })
              }
            />
          </div>
          <div className='space-y-2 sm:col-span-2'>
            <Label htmlFor='bepusdt-notify-url'>
              {t('Notify URL override (optional)')}
            </Label>
            <Input
              id='bepusdt-notify-url'
              value={bepusdt.notify_url}
              placeholder={bepusdt.default_notify_url}
              onChange={(event) =>
                setBepusdt({ ...bepusdt, notify_url: event.target.value })
              }
            />
            <p className='text-muted-foreground text-xs'>
              {t('Leave empty to use {{url}}', {
                url: bepusdt.default_notify_url,
              })}
            </p>
          </div>
        </div>

        <div className='grid gap-4 xl:grid-cols-3'>
          {bepusdt.channels.map((channel) => {
            const network = BEPUSDT_TRADE_TYPES.find(
              (item) => item.tradeType === channel.trade_type
            )?.network
            const idPrefix = `bepusdt-${channel.id}`
            return (
              <div key={channel.trade_type} className='space-y-4 rounded-lg border p-4'>
                <div className='flex items-center justify-between gap-2'>
                  <div className='flex items-center gap-2'>
                    <Badge variant='secondary'>{network}</Badge>
                    <code className='text-muted-foreground text-xs'>
                      {channel.trade_type}
                    </code>
                  </div>
                  <Switch
                    checked={channel.enabled}
                    aria-label={t('Enable {{name}}', { name: channel.name })}
                    onCheckedChange={(enabled) =>
                      updateBepusdtChannel(channel.trade_type, { enabled })
                    }
                  />
                </div>
                <div className='space-y-2'>
                  <Label htmlFor={`${idPrefix}-name`}>
                    {t('Display name')}
                  </Label>
                  <Input
                    id={`${idPrefix}-name`}
                    value={channel.name}
                    onChange={(event) =>
                      updateBepusdtChannel(channel.trade_type, {
                        name: event.target.value,
                      })
                    }
                  />
                </div>
                <PaymentChannelLimitFields
                  idPrefix={idPrefix}
                  value={channel}
                  onChange={(limits) =>
                    updateBepusdtChannel(channel.trade_type, limits)
                  }
                />
              </div>
            )
          })}
        </div>
      </section>

      <div className='flex justify-end'>
        <Button
          type='button'
          onClick={handleSave}
          disabled={mutation.isPending}
        >
          {mutation.isPending && <Loader2 className='h-4 w-4 animate-spin' />}
          {t('Save payment channels')}
        </Button>
      </div>

      <EpayChannelDialog
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null)
        }}
        channel={editing?.channel ?? null}
        isNew={editing?.isNew ?? false}
        existingIds={
          editing?.isNew ? epayChannels.map((channel) => channel.id) : []
        }
        onSave={(saved) => {
          setEpayChannels(
            editing?.isNew
              ? [...epayChannels, saved]
              : epayChannels.map((channel) =>
                  channel.id === saved.id ? saved : channel
                )
          )
        }}
      />
    </div>
  )
}
