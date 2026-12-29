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
  /** CNY the user pays, which is also what the gateway charges */
  pay: number
  /** Channel fee the user bears, deducted from the credit */
  fee: number
  /** CNY credited to the wallet: pay minus fee */
  credit: number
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
 * for display: the user pays the amount, and a customer surcharge
 * (pay × fee_rate% + fixed_fee, in cents) is deducted from the credit. The
 * server recomputes it when the order is created.
 */
export function quotePaymentChannel(
  channel: PaymentChannel,
  payAmount: number
): PaymentChannelQuote {
  const pay = roundCents(payAmount)
  const inRange =
    !(channel.min_amount > 0 && pay < channel.min_amount) &&
    !(channel.max_amount > 0 && pay > channel.max_amount)
  if (channel.fee_policy !== 'customer_surcharge') {
    return { inRange, pay, fee: 0, credit: pay }
  }
  const fee = roundCents(
    (pay * channel.fee_rate) / 100 + (channel.fixed_fee || 0)
  )
  return { inRange, pay, fee, credit: roundCents(pay - fee) }
}

/**
 * The fee rule of a channel the user bears, as display text such as "2%" or
 * "3% + ¥0.5"; undefined when the merchant absorbs the fee.
 */
export function formatChannelFeeRate(
  channel: PaymentChannel
): string | undefined {
  if (channel.fee_policy !== 'customer_surcharge') return undefined
  const rate = channel.fee_rate || 0
  const fixed = channel.fixed_fee || 0
  if (rate <= 0 && fixed <= 0) return undefined
  if (fixed <= 0) return `${rate}%`
  if (rate <= 0) return `¥${fixed}`
  return `${rate}% + ¥${fixed}`
}

/**
 * The channel whose fee applies to every amount when all channels share one
 * fee rule, so the page can state the fee before a channel is chosen;
 * undefined when there are no channels or their fee rules differ.
 */
export function getSharedFeeChannel(
  channels: PaymentChannel[]
): PaymentChannel | undefined {
  const [first] = channels
  if (!first) return undefined
  const rate = formatChannelFeeRate(first)
  return channels.every((channel) => formatChannelFeeRate(channel) === rate)
    ? first
    : undefined
}

/**
 * Lists the channels to show for an amount paid: out-of-range channels are
 * hidden when configured so, otherwise shown disabled.
 */
export function listPaymentChannelOptions(
  channels: PaymentChannel[],
  payAmount: number
): PaymentChannelOption[] {
  return channels
    .map((channel) => {
      const quote = quotePaymentChannel(channel, payAmount)
      return { channel, quote, disabled: !quote.inRange }
    })
    .filter(
      (option) => !(option.disabled && option.channel.hide_amount_out_range)
    )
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
