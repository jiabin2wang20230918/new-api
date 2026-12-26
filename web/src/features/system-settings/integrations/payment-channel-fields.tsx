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
import * as React from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import type { FeePolicy, PaymentChannelLimits } from './payment-channels-api'

interface DecimalInputProps {
  id: string
  value: number
  onChange: (value: number) => void
  step?: string
  'aria-label'?: string
}

/**
 * Numeric input that keeps the typed text, so partial decimals such as
 * "5." survive until the number is complete. Empty text means 0.
 */
export function DecimalInput(props: DecimalInputProps) {
  const [text, setText] = React.useState(String(props.value))

  React.useEffect(() => {
    setText((current) =>
      Number(current || 0) === props.value ? current : String(props.value)
    )
  }, [props.value])

  return (
    <Input
      id={props.id}
      type='number'
      min={0}
      step={props.step ?? '0.01'}
      inputMode='decimal'
      value={text}
      aria-label={props['aria-label']}
      onChange={(event) => {
        setText(event.target.value)
        const next = Number(event.target.value || 0)
        if (Number.isFinite(next) && next >= 0) props.onChange(next)
      }}
    />
  )
}

interface PaymentChannelLimitFieldsProps {
  idPrefix: string
  value: PaymentChannelLimits
  onChange: (value: PaymentChannelLimits) => void
}

/** Amount range and fee fields shared by Epay and BEpusdt channels. */
export function PaymentChannelLimitFields(
  props: PaymentChannelLimitFieldsProps
) {
  const { t } = useTranslation()
  const update = (patch: Partial<PaymentChannelLimits>) =>
    props.onChange({ ...props.value, ...patch })
  const feePolicyItems = [
    { value: 'merchant_absorb', label: t('Merchant absorbs the fee') },
    { value: 'customer_surcharge', label: t('Customer pays the fee') },
  ]

  return (
    <div className='grid gap-4 sm:grid-cols-2'>
      <div className='space-y-2'>
        <Label htmlFor={`${props.idPrefix}-min`}>
          {t('Minimum amount (CNY)')}
        </Label>
        <DecimalInput
          id={`${props.idPrefix}-min`}
          value={props.value.min_amount}
          onChange={(min_amount) => update({ min_amount })}
        />
        <p className='text-muted-foreground text-xs'>{t('0 means no limit')}</p>
      </div>
      <div className='space-y-2'>
        <Label htmlFor={`${props.idPrefix}-max`}>
          {t('Maximum amount (CNY)')}
        </Label>
        <DecimalInput
          id={`${props.idPrefix}-max`}
          value={props.value.max_amount}
          onChange={(max_amount) => update({ max_amount })}
        />
        <p className='text-muted-foreground text-xs'>{t('0 means no limit')}</p>
      </div>
      <div className='flex items-center justify-between gap-3 rounded-md border p-3 sm:col-span-2'>
        <div className='space-y-0.5'>
          <Label htmlFor={`${props.idPrefix}-hide`}>
            {t('Hide when the amount is out of range')}
          </Label>
          <p className='text-muted-foreground text-xs'>
            {t(
              'When off, the channel stays visible but disabled with a hint.'
            )}
          </p>
        </div>
        <Switch
          id={`${props.idPrefix}-hide`}
          checked={props.value.hide_amount_out_range}
          onCheckedChange={(hide_amount_out_range) =>
            update({ hide_amount_out_range })
          }
        />
      </div>
      <div className='space-y-2 sm:col-span-2'>
        <Label htmlFor={`${props.idPrefix}-fee-policy`}>
          {t('Fee policy')}
        </Label>
        <Select
          items={feePolicyItems}
          value={props.value.fee_policy || 'merchant_absorb'}
          onValueChange={(value) => {
            if (value) update({ fee_policy: value as FeePolicy })
          }}
        >
          <SelectTrigger id={`${props.idPrefix}-fee-policy`} className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {feePolicyItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div className='space-y-2'>
        <Label htmlFor={`${props.idPrefix}-fee-rate`}>{t('Fee rate (%)')}</Label>
        <DecimalInput
          id={`${props.idPrefix}-fee-rate`}
          value={props.value.fee_rate}
          onChange={(fee_rate) => update({ fee_rate })}
        />
      </div>
      <div className='space-y-2'>
        <Label htmlFor={`${props.idPrefix}-fixed-fee`}>
          {t('Fixed fee (CNY)')}
        </Label>
        <DecimalInput
          id={`${props.idPrefix}-fixed-fee`}
          value={props.value.fixed_fee}
          onChange={(fixed_fee) => update({ fixed_fee })}
        />
      </div>
    </div>
  )
}

/** Returns the translated first limit error, or null. */
export function validatePaymentChannelLimits(
  limits: PaymentChannelLimits,
  t: (key: string) => string
): string | null {
  if (limits.max_amount > 0 && limits.min_amount > limits.max_amount) {
    return t('Payment channel minimum amount cannot exceed the maximum amount')
  }
  if (limits.fee_rate < 0 || limits.fee_rate >= 100) {
    return t('Payment channel fee rate must be between 0 and 100')
  }
  return null
}
