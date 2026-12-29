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
import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { useTopupOrderStatus } from '../../hooks'
import { formatCountdown, formatCurrency, secondsUntil } from '../../lib'
import type { BepusdtCheckout } from '../../types'

interface BepusdtCheckoutDialogProps {
  checkout: BepusdtCheckout | null
  onOpenChange: (open: boolean) => void
  onPaid: () => void
}

type CheckoutState = 'pending' | 'success' | 'expired' | 'failed'

export function BepusdtCheckoutDialog(props: BepusdtCheckoutDialogProps) {
  const { t } = useTranslation()
  const checkout = props.checkout
  const [nowMs, setNowMs] = useState(() => Date.now())
  const statusQuery = useTopupOrderStatus(checkout?.trade_no ?? null)
  const paidNotifiedRef = useRef<string | null>(null)

  useEffect(() => {
    if (!checkout) return
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [checkout])

  const remoteStatus = statusQuery.data?.status
  const secondsLeft = checkout ? secondsUntil(checkout.expire_at, nowMs) : 0
  let state: CheckoutState = 'pending'
  if (remoteStatus === 'success') {
    state = 'success'
  } else if (remoteStatus === 'expired' || remoteStatus === 'failed') {
    state = remoteStatus
  } else if (checkout && secondsLeft === 0) {
    state = 'expired'
  }

  const onPaid = props.onPaid
  useEffect(() => {
    if (state !== 'success' || !checkout) return
    if (paidNotifiedRef.current === checkout.trade_no) return
    paidNotifiedRef.current = checkout.trade_no
    onPaid()
  }, [state, checkout, onPaid])

  if (!checkout) return null

  return (
    <Dialog
      open
      onOpenChange={props.onOpenChange}
      title={t('Pay with USDT')}
      description={t('Order {{tradeNo}}', { tradeNo: checkout.trade_no })}
      contentClassName='sm:max-w-[460px]'
      bodyClassName='space-y-4'
      footer={
        <Button
          type='button'
          variant='outline'
          onClick={() => props.onOpenChange(false)}
        >
          {state === 'pending' ? t('Pay later') : t('Close')}
        </Button>
      }
    >
      <div className='flex items-center justify-between gap-2'>
        <Badge variant='secondary'>{checkout.chain_name}</Badge>
        {state === 'pending' && (
          <span
            className='text-muted-foreground flex items-center gap-1 text-sm tabular-nums'
            aria-live='off'
          >
            <Clock className='h-4 w-4' aria-hidden='true' />
            {t('Expires in {{time}}', { time: formatCountdown(secondsLeft) })}
          </span>
        )}
      </div>

      {state === 'success' && (
        <Alert role='status'>
          <CheckCircle2 className='h-4 w-4 text-green-600' />
          <AlertTitle>{t('Payment received')}</AlertTitle>
          <AlertDescription>
            {t('Your balance has been credited.')}
          </AlertDescription>
        </Alert>
      )}
      {(state === 'expired' || state === 'failed') && (
        <Alert variant='destructive' role='status'>
          <XCircle className='h-4 w-4' />
          <AlertTitle>
            {state === 'expired' ? t('Order expired') : t('Order failed')}
          </AlertTitle>
          <AlertDescription>
            {t(
              'Do not send funds to this address for this order. Create a new order to pay.'
            )}
          </AlertDescription>
        </Alert>
      )}

      {state === 'pending' && (
        <>
          <div className='flex justify-center'>
            <div className='rounded-lg border bg-white p-3'>
              <QRCodeSVG
                value={checkout.wallet_address}
                size={176}
                title={t('Receiving wallet address QR code')}
              />
            </div>
          </div>

          <div className='space-y-1'>
            <p className='text-muted-foreground text-xs'>
              {t('Receiving address')}
            </p>
            <div className='bg-muted/50 flex items-center gap-2 rounded-md border p-2'>
              <code className='min-w-0 flex-1 text-xs break-all'>
                {checkout.wallet_address}
              </code>
              <CopyButton
                value={checkout.wallet_address}
                aria-label={t('Copy address')}
              />
            </div>
          </div>

          <div className='space-y-1'>
            <p className='text-muted-foreground text-xs'>
              {t('Exact USDT amount')}
            </p>
            <div className='bg-muted/50 flex items-center gap-2 rounded-md border p-2'>
              <span className='flex-1 text-2xl font-semibold tabular-nums'>
                {checkout.actual_usdt_amount}{' '}
                <span className='text-muted-foreground text-sm'>USDT</span>
              </span>
              <CopyButton
                value={checkout.actual_usdt_amount}
                aria-label={t('Copy amount')}
              />
            </div>
          </div>

          <Alert variant='destructive'>
            <AlertTriangle className='h-4 w-4' />
            <AlertTitle>{t('Transfer the exact amount')}</AlertTitle>
            <AlertDescription>
              {t(
                'Send exactly {{amount}} USDT, including every decimal, on the {{chain}} network. A different amount or network cannot be matched to this order.',
                {
                  amount: checkout.actual_usdt_amount,
                  chain: checkout.chain_name,
                }
              )}
            </AlertDescription>
          </Alert>
        </>
      )}

      <div className='space-y-1 border-t pt-3 text-sm'>
        <div className='flex justify-between'>
          <span className='text-muted-foreground'>{t('Amount paid')}</span>
          <span>¥{formatCurrency(checkout.payable_cny)}</span>
        </div>
        {checkout.fee_cny > 0 && (
          <div className='flex justify-between'>
            <span className='text-muted-foreground'>{t('Payment fee')}</span>
            <span>− ¥{formatCurrency(checkout.fee_cny)}</span>
          </div>
        )}
        <div className='flex justify-between font-medium'>
          <span>{t('Credited amount')}</span>
          <span>¥{formatCurrency(checkout.credit_cny)}</span>
        </div>
      </div>
    </Dialog>
  )
}
