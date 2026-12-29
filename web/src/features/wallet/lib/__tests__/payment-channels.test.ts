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
import { describe, expect, it } from 'vitest'

import type { PaymentChannel } from '../../types'
import {
  formatChannelFeeRate,
  formatCountdown,
  getSharedFeeChannel,
  listPaymentChannelOptions,
  quotePaymentChannel,
  secondsUntil,
} from '../payment-channels'

function channel(overrides: Partial<PaymentChannel>): PaymentChannel {
  return {
    id: 'wx-1',
    name: 'WeChat 1',
    provider: 'epay',
    channel_type: 'wxpay',
    min_amount: 0,
    max_amount: 0,
    hide_amount_out_range: false,
    fee_policy: 'merchant_absorb',
    fee_rate: 0,
    fixed_fee: 0,
    sort_order: 1,
    ...overrides,
  }
}

describe('quotePaymentChannel', () => {
  it('deducts the rate and fixed fee in cents from the credit when the customer bears the fee', () => {
    const quote = quotePaymentChannel(
      channel({
        fee_policy: 'customer_surcharge',
        fee_rate: 5.5,
        fixed_fee: 0.3,
      }),
      103.5
    )
    expect(quote).toEqual({
      inRange: true,
      pay: 103.5,
      fee: 5.99,
      credit: 97.51,
    })
  })

  it('credits the whole payment when the merchant absorbs the fee', () => {
    const quote = quotePaymentChannel(channel({ fee_rate: 3 }), 100)
    expect(quote).toEqual({ inRange: true, pay: 100, fee: 0, credit: 100 })
  })
})

describe('formatChannelFeeRate', () => {
  it.each([
    [{ fee_policy: 'customer_surcharge', fee_rate: 2 }, '2%'],
    [
      { fee_policy: 'customer_surcharge', fee_rate: 3, fixed_fee: 0.5 },
      '3% + ¥0.5',
    ],
    [{ fee_policy: 'customer_surcharge', fixed_fee: 1 }, '¥1'],
    [{ fee_policy: 'customer_surcharge' }, undefined],
    [{ fee_policy: 'merchant_absorb', fee_rate: 2 }, undefined],
  ] as const)('formats %o as %s', (overrides, expected) => {
    expect(formatChannelFeeRate(channel(overrides))).toBe(expected)
  })
})

describe('getSharedFeeChannel', () => {
  const alipay = channel({
    id: 'alipay',
    fee_policy: 'customer_surcharge',
    fee_rate: 2,
  })

  it('returns the channel when every channel has the same fee rule', () => {
    const wechat = { ...alipay, id: 'wechat' }
    expect(getSharedFeeChannel([alipay, wechat])).toBe(alipay)
  })

  it('returns undefined when fee rules differ or there are no channels', () => {
    expect(
      getSharedFeeChannel([alipay, channel({ id: 'absorb' })])
    ).toBeUndefined()
    expect(getSharedFeeChannel([])).toBeUndefined()
  })
})

describe('listPaymentChannelOptions', () => {
  const ranged = [
    channel({ id: 'hidden', min_amount: 50, hide_amount_out_range: true }),
    channel({ id: 'shown', max_amount: 20 }),
    channel({ id: 'open' }),
  ]

  it('hides out-of-range channels set to hide and disables the others', () => {
    const options = listPaymentChannelOptions(ranged, 30)
    expect(
      options.map((option) => [option.channel.id, option.disabled])
    ).toEqual([
      ['shown', true],
      ['open', false],
    ])
  })

  it('keeps every channel enabled when the amount is inside all ranges', () => {
    const options = listPaymentChannelOptions(ranged.slice(0, 1), 50)
    expect(options.map((option) => option.disabled)).toEqual([false])
  })

  // The production Alipay channel: a 2% customer surcharge, with the
  // 2000 CNY Epay order limit as max_amount.
  it('allows paying 2000 CNY on the 2% channel and credits 1960', () => {
    const alipay = channel({
      id: 'alipay',
      channel_type: 'alipay',
      min_amount: 20,
      max_amount: 2000,
      fee_policy: 'customer_surcharge',
      fee_rate: 2,
    })

    const [top] = listPaymentChannelOptions([alipay], 2000)
    expect(top.disabled).toBe(false)
    expect(top.quote).toEqual({
      inRange: true,
      pay: 2000,
      fee: 40,
      credit: 1960,
    })

    const [above] = listPaymentChannelOptions([alipay], 2001)
    expect(above.disabled).toBe(true)
  })
})

describe('checkout countdown', () => {
  it('counts down to zero and formats as minutes and seconds', () => {
    expect(secondsUntil(1_000_125, 1_000_000_000)).toBe(125)
    expect(secondsUntil(1_000_000, 1_000_005_000)).toBe(0)
    expect(formatCountdown(125)).toBe('02:05')
  })
})
