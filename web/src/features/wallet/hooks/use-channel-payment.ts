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
import i18next from 'i18next'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { handleServerError } from '@/lib/handle-server-error'

import {
  calculateAmount,
  getTopupOrderStatus,
  isApiSuccess,
  requestBepusdtPayment,
  requestPayment,
} from '../api'
import { submitPaymentForm } from '../lib'
import type { BepusdtCheckout, PaymentChannel } from '../types'

/**
 * Base CNY amount of a top-up, which channel ranges and fees apply to. It is
 * the regular /api/user/amount result regardless of the selected method.
 */
export function useChannelBaseAmount(topupAmount: number, enabled: boolean) {
  const [baseAmount, setBaseAmount] = useState(0)

  useEffect(() => {
    if (!enabled || topupAmount <= 0) {
      setBaseAmount(0)
      return
    }
    let cancelled = false
    calculateAmount({ amount: topupAmount })
      .then((response) => {
        if (cancelled) return
        const value =
          isApiSuccess(response) && response.data
            ? Number.parseFloat(response.data)
            : 0
        setBaseAmount(Number.isFinite(value) ? value : 0)
      })
      .catch(() => {
        if (!cancelled) setBaseAmount(0)
      })
    return () => {
      cancelled = true
    }
  }, [topupAmount, enabled])

  return baseAmount
}

/**
 * Starts a channel payment: Epay channels redirect to the gateway, BEpusdt
 * channels return the checkout to show.
 */
export function useChannelPayment() {
  const [processing, setProcessing] = useState(false)

  const processChannelPayment = useCallback(
    async (
      channel: PaymentChannel,
      topupAmount: number
    ): Promise<{ ok: boolean; checkout?: BepusdtCheckout }> => {
      const amount = Math.floor(topupAmount)
      try {
        setProcessing(true)
        if (channel.provider === 'bepusdt') {
          const response = await requestBepusdtPayment({
            amount,
            channel_id: channel.id,
          })
          if (!isApiSuccess(response) || typeof response.data !== 'object') {
            handleServerError(response, i18next.t('Payment request failed'))
            return { ok: false }
          }
          return { ok: true, checkout: response.data }
        }
        const response = await requestPayment({
          amount,
          payment_method: channel.channel_type ?? '',
          channel_id: channel.id,
        })
        const url = (response as { url?: string }).url
        if (!isApiSuccess(response) || !response.data || !url) {
          handleServerError(response, i18next.t('Payment request failed'))
          return { ok: false }
        }
        submitPaymentForm(url, response.data)
        toast.success(i18next.t('Redirecting to payment page...'))
        return { ok: true }
      } catch (error) {
        handleServerError(error, i18next.t('Payment request failed'))
        return { ok: false }
      } finally {
        setProcessing(false)
      }
    },
    []
  )

  return { processing, processChannelPayment }
}

const ORDER_STATUS_POLL_INTERVAL_MS = 4000

/**
 * Polls an order every few seconds while it is pending.
 */
export function useTopupOrderStatus(tradeNo: string | null) {
  return useQuery({
    queryKey: ['wallet', 'topup-order-status', tradeNo],
    enabled: !!tradeNo,
    queryFn: async () => {
      const response = await getTopupOrderStatus(tradeNo ?? '')
      if (!response.success || !response.data) {
        throw new Error(response.message || 'Failed to load order status')
      }
      return response.data
    },
    refetchInterval: (query) =>
      query.state.data?.status === 'pending' || !query.state.data
        ? ORDER_STATUS_POLL_INTERVAL_MS
        : false,
    meta: { errorToast: false },
  })
}
