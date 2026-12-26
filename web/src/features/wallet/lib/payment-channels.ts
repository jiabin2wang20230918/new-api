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
import type { PaymentChannel } from '../types'

export interface PaymentChannelQuote {
  inRange: boolean
  /** Base CNY amount, which the credited quota follows */
  base: number
  fee: number
  payable: number
}

export interface PaymentChannelOption {
  channel: PaymentChannel
  quote: PaymentChannelQuote
  disabled: boolean
}

function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

/**
 * Mirrors the server fee rule (setting/operation_setting PaymentChannelLimits.Fee)
 * for display. The server recomputes it when the order is created.
 */
export function quotePaymentChannel(
  channel: PaymentChannel,
  baseAmount: number
): PaymentChannelQuote {
  const base = roundCents(baseAmount)
  const inRange =
    !(channel.min_amount > 0 && base < channel.min_amount) &&
    !(channel.max_amount > 0 && base > channel.max_amount)
  if (channel.fee_policy !== 'customer_surcharge') {
    return { inRange, base, fee: 0, payable: base }
  }
  const fee = roundCents(
    (base * channel.fee_rate) / 100 + (channel.fixed_fee || 0)
  )
  return { inRange, base, fee, payable: roundCents(base + fee) }
}

/**
 * Lists the channels to show for an amount: out-of-range channels are hidden
 * when configured so, otherwise shown disabled.
 */
export function listPaymentChannelOptions(
  channels: PaymentChannel[],
  baseAmount: number
): PaymentChannelOption[] {
  return channels
    .map((channel) => {
      const quote = quotePaymentChannel(channel, baseAmount)
      return { channel, quote, disabled: !quote.inRange }
    })
    .filter((option) => !(option.disabled && option.channel.hide_amount_out_range))
}

/** Short badge label of a channel's network or wallet type. */
export function getPaymentChannelBadge(channel: PaymentChannel): string {
  switch (channel.trade_type) {
    case 'usdt.trc20':
      return 'USDT TRC20'
    case 'usdt.bep20':
      return 'USDT BSC'
    case 'usdt.solana':
      return 'USDT Solana'
  }
  return channel.channel_type === 'wxpay' ? 'WeChat Pay' : 'Alipay'
}

/** Whole seconds left until a Unix timestamp, never negative. */
export function secondsUntil(expireAt: number, nowMs: number): number {
  return Math.max(0, Math.floor(expireAt - nowMs / 1000))
}

/** Formats a countdown as mm:ss. */
export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}
