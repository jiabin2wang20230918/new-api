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
import { Coins, Loader2 } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

import {
  formatChannelFeeRate,
  formatCurrency,
  getPaymentChannelBadge,
  getPaymentIcon,
  listPaymentChannelOptions,
} from '../lib'
import type { PaymentChannel } from '../types'

interface PaymentChannelsSectionProps {
  channels: PaymentChannel[]
  /** CNY the entered top-up pays */
  payAmount: number
  paymentLoading: string | null
  onSelect: (channel: PaymentChannel) => void
}

export function channelLoadingKey(channel: PaymentChannel) {
  return `channel-${channel.id}`
}

export function PaymentChannelsSection(props: PaymentChannelsSectionProps) {
  const { t } = useTranslation()
  const options = useMemo(
    () => listPaymentChannelOptions(props.channels, props.payAmount),
    [props.channels, props.payAmount]
  )

  if (props.channels.length === 0) return null

  const describeRange = (channel: PaymentChannel) => {
    if (channel.min_amount > 0 && channel.max_amount > 0) {
      return t('Available for ¥{{min}} – ¥{{max}}', {
        min: channel.min_amount,
        max: channel.max_amount,
      })
    }
    if (channel.min_amount > 0) {
      return t('Minimum ¥{{min}}', { min: channel.min_amount })
    }
    return t('Maximum ¥{{max}}', { max: channel.max_amount })
  }

  return (
    <div className='space-y-2.5 sm:space-y-3'>
      <Label className='text-muted-foreground text-xs font-medium tracking-wider uppercase'>
        {t('Payment channels')}
      </Label>
      {options.length === 0 ? (
        <p className='text-muted-foreground text-sm'>
          {t('No payment channel supports this amount.')}
        </p>
      ) : (
        <div className='grid grid-cols-1 gap-1.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3'>
          {options.map(({ channel, quote, disabled }) => {
            const isUsdt = channel.provider === 'bepusdt'
            const loading = props.paymentLoading === channelLoadingKey(channel)
            const hint = disabled ? describeRange(channel) : undefined
            let icon = isUsdt ? (
              <Coins className='h-4 w-4 text-emerald-600' aria-hidden='true' />
            ) : (
              getPaymentIcon(channel.channel_type, 'h-4 w-4')
            )
            if (loading) {
              icon = <Loader2 className='h-4 w-4 animate-spin' />
            }
            return (
              <Button
                key={channel.id}
                variant='outline'
                disabled={disabled || !!props.paymentLoading}
                title={hint}
                aria-label={hint ? `${channel.name}. ${hint}` : channel.name}
                onClick={() => props.onSelect(channel)}
                className='h-auto min-h-14 min-w-0 justify-start gap-2 rounded-lg px-3 py-2 text-left'
              >
                {icon}
                <span className='flex min-w-0 flex-1 flex-col items-start gap-0.5'>
                  <span className='flex w-full min-w-0 items-center gap-1.5'>
                    <span className='truncate'>{channel.name}</span>
                    <Badge
                      variant={isUsdt ? 'secondary' : 'outline'}
                      className='shrink-0'
                    >
                      {t(getPaymentChannelBadge(channel))}
                    </Badge>
                  </span>
                  {hint ? (
                    <span className='text-muted-foreground max-w-full truncate text-[11px] leading-4 font-normal'>
                      {hint}
                    </span>
                  ) : (
                    quote.fee > 0 && (
                      <span className='text-muted-foreground max-w-full truncate text-[11px] leading-4 font-normal'>
                        {t('Fee {{rate}} ¥{{fee}} · Credited ¥{{credit}}', {
                          rate: formatChannelFeeRate(channel),
                          fee: formatCurrency(quote.fee),
                          credit: formatCurrency(quote.credit),
                        })}
                      </span>
                    )
                  )}
                </span>
              </Button>
            )
          })}
        </div>
      )}
    </div>
  )
}
