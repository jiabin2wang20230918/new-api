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

import { Dialog } from '@/components/dialog'
import { PasswordInput } from '@/components/password-input'
import { Button } from '@/components/ui/button'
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

import {
  DecimalInput,
  PaymentChannelLimitFields,
  validatePaymentChannelLimits,
} from './payment-channel-fields'
import type { EpayChannelConfig, EpayChannelType } from './payment-channels-api'

interface EpayChannelDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  channel: EpayChannelConfig | null
  isNew: boolean
  existingIds: string[]
  onSave: (channel: EpayChannelConfig) => void
}

const CHANNEL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export function EpayChannelDialog(props: EpayChannelDialogProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = React.useState<EpayChannelConfig | null>(
    props.channel
  )
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (props.open) {
      setDraft(props.channel)
      setError(null)
    }
  }, [props.open, props.channel])

  if (!draft) return null

  const update = (patch: Partial<EpayChannelConfig>) =>
    setDraft({ ...draft, ...patch })
  const channelTypeItems = [
    { value: 'alipay', label: t('Alipay') },
    { value: 'wxpay', label: t('WeChat Pay') },
  ]

  const handleSave = () => {
    const id = draft.id.trim()
    if (!CHANNEL_ID_PATTERN.test(id)) {
      setError(
        t(
          'Payment channel ID may only contain letters, digits, hyphens, and underscores'
        )
      )
      return
    }
    if (props.existingIds.includes(id)) {
      setError(t('This channel ID is already used'))
      return
    }
    if (!draft.name.trim()) {
      setError(t('Payment channel name is required'))
      return
    }
    const keyMissing = !draft.epay_key.trim() && !draft.epay_key_configured
    if (
      draft.enabled &&
      (!draft.pay_address.trim() || !draft.epay_id.trim() || keyMissing)
    ) {
      setError(
        t(
          'An enabled channel needs a gateway URL, merchant ID, and merchant key'
        )
      )
      return
    }
    const limitError = validatePaymentChannelLimits(draft, t)
    if (limitError) {
      setError(limitError)
      return
    }
    props.onSave({
      ...draft,
      id,
      name: draft.name.trim(),
      pay_address: draft.pay_address.trim().replace(/\/+$/, ''),
      epay_id: draft.epay_id.trim(),
    })
    props.onOpenChange(false)
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.isNew ? t('Add Epay channel') : t('Edit Epay channel')}
      description={t(
        'Each channel signs orders with its own merchant credentials.'
      )}
      contentClassName='sm:max-w-[640px]'
      bodyClassName='space-y-4'
      footer={
        <>
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Cancel')}
          </Button>
          <Button type='button' onClick={handleSave}>
            {props.isNew ? t('Add') : t('Update')}
          </Button>
        </>
      }
    >
      <div className='grid gap-4 sm:grid-cols-2'>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-name'>{t('Name')}</Label>
          <Input
            id='epay-channel-name'
            value={draft.name}
            placeholder={t('e.g., WeChat Pay channel 1')}
            onChange={(event) => update({ name: event.target.value })}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-id'>{t('Channel ID')}</Label>
          <Input
            id='epay-channel-id'
            value={draft.id}
            disabled={!props.isNew}
            onChange={(event) => update({ id: event.target.value })}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-type'>{t('Type')}</Label>
          <Select
            items={channelTypeItems}
            value={draft.channel_type}
            onValueChange={(value) => {
              if (value) update({ channel_type: value as EpayChannelType })
            }}
          >
            <SelectTrigger id='epay-channel-type' className='w-full'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              <SelectGroup>
                {channelTypeItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-sort'>{t('Sort order')}</Label>
          <DecimalInput
            id='epay-channel-sort'
            step='1'
            value={draft.sort_order}
            onChange={(value) => update({ sort_order: Math.floor(value) })}
          />
        </div>
        <div className='space-y-2 sm:col-span-2'>
          <Label htmlFor='epay-channel-address'>{t('Gateway URL')}</Label>
          <Input
            id='epay-channel-address'
            value={draft.pay_address}
            placeholder='https://pay.example.com'
            onChange={(event) => update({ pay_address: event.target.value })}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-pid'>{t('Merchant ID')}</Label>
          <Input
            id='epay-channel-pid'
            value={draft.epay_id}
            onChange={(event) => update({ epay_id: event.target.value })}
          />
        </div>
        <div className='space-y-2'>
          <Label htmlFor='epay-channel-key'>{t('Merchant key')}</Label>
          <PasswordInput
            id='epay-channel-key'
            autoComplete='new-password'
            value={draft.epay_key}
            placeholder={
              draft.epay_key_configured
                ? t('Configured. Leave empty to keep the current key')
                : t('Enter the merchant key')
            }
            onChange={(event) => update({ epay_key: event.target.value })}
          />
        </div>
        <div className='flex items-center justify-between gap-3 rounded-md border p-3 sm:col-span-2'>
          <Label htmlFor='epay-channel-enabled'>{t('Enabled')}</Label>
          <Switch
            id='epay-channel-enabled'
            checked={draft.enabled}
            onCheckedChange={(enabled) => update({ enabled })}
          />
        </div>
      </div>
      <PaymentChannelLimitFields
        idPrefix='epay-channel'
        value={draft}
        onChange={(limits) => setDraft({ ...draft, ...limits })}
      />
      {error && (
        <p role='alert' className='text-destructive text-sm'>
          {error}
        </p>
      )}
    </Dialog>
  )
}
