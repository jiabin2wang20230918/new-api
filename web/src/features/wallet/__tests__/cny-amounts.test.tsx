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
import { render, screen, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import zh from '@/i18n/locales/zh.json'

import { PaymentConfirmDialog } from '../components/dialogs/payment-confirm-dialog'
import { RechargeFormCard } from '../components/recharge-form-card'
import type { PaymentChannel, TopupInfo } from '../types'

const i18n = createInstance()

beforeEach(async () => {
  await i18n.use(initReactI18next).init({
    lng: 'zh',
    fallbackLng: false,
    nsSeparator: false,
    resources: { zh },
    interpolation: { escapeValue: false },
  })
})

// Production configuration: CNY display, price and exchange rate 7.3, and
// one enabled Alipay Epay channel with a 2% customer surcharge for 20–2000.
const alipay: PaymentChannel = {
  id: 'alipay',
  name: '支付宝',
  provider: 'epay',
  channel_type: 'alipay',
  min_amount: 20,
  max_amount: 2000,
  hide_amount_out_range: false,
  fee_policy: 'customer_surcharge',
  fee_rate: 2,
  fixed_fee: 0,
  sort_order: 1,
}

const topupInfo: TopupInfo = {
  enable_online_topup: false,
  enable_stripe_topup: false,
  enable_channel_topup: true,
  payment_channels: [alipay],
  pay_methods: [],
  min_topup: 8,
  stripe_min_topup: 0,
  amount_options: [100, 200, 300, 500, 1000, 2000],
  topup_amount_unit: 'CNY',
  discount: {},
  epay_max_topup: 2000,
  epay_max_pay_money: 2000,
}

const presets = topupInfo.amount_options.map((value) => ({ value }))

// With CNY amounts /api/user/amount answers the amount itself.
function renderCard(amount: number) {
  render(
    <I18nextProvider i18n={i18n}>
      <RechargeFormCard
        topupInfo={topupInfo}
        presetAmounts={presets}
        selectedPreset={null}
        topupAmount={amount}
        paymentAmount={amount}
        priceRatio={7.3}
        usdExchangeRate={7.3}
        amountInCny
        channelPayAmount={amount}
        calculating={false}
        paymentLoading={null}
        redemptionCode=''
        redeeming={false}
        onSelectPreset={vi.fn()}
        onTopupAmountChange={vi.fn()}
        onPaymentMethodSelect={vi.fn()}
        onRedemptionCodeChange={vi.fn()}
        onRedeem={vi.fn()}
        onChannelSelect={vi.fn()}
      />
    </I18nextProvider>
  )
}

describe('wallet top-up with CNY amounts', () => {
  it('shows round CNY presets up to 2000 with the amount credited after the 2% fee', () => {
    renderCard(100)

    for (const [pay, credit] of [
      ['100', '98'],
      ['300', '294'],
      ['2,000', '1,960'],
    ]) {
      const card = screen.getByRole('button', { name: new RegExp(`^¥${pay}`) })
      expect(card).toHaveTextContent(`到账 ¥${credit}`)
    }
    expect(screen.queryByText('1,956.4')).not.toBeInTheDocument()
    expect(screen.queryByText('73')).not.toBeInTheDocument()
    expect(
      screen.getByText('支付渠道手续费 2%，从到账金额中扣除')
    ).toBeInTheDocument()
  })

  it('takes the custom amount in CNY and pays it without adding the fee', () => {
    renderCard(2000)

    const input = screen.getByLabelText('自定义金额（人民币）')
    expect(input).toHaveValue(2000)
    expect(input).toHaveAttribute('placeholder', '最低 ¥8')
    expect(screen.getByText('待支付金额：').nextSibling).toHaveTextContent(
      '¥2,000'
    )
    expect(
      screen.getByText('手续费 2%（¥40）· 到账 ¥1,960', { selector: 'p' })
    ).toBeInTheDocument()

    const channel = screen.getByRole('button', { name: '支付宝' })
    expect(channel).toBeEnabled()
    expect(channel).toHaveTextContent('手续费 2%（¥40）· 到账 ¥1,960')
  })

  it('disables the channel for a payment above 2000 CNY', () => {
    renderCard(2001)

    expect(
      screen.getByRole('button', { name: '支付宝. 适用金额 ¥20 – ¥2000' })
    ).toBeDisabled()
  })

  it('confirms the payment as amount paid, fee deducted and amount credited', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <PaymentConfirmDialog
          open
          onOpenChange={vi.fn()}
          onConfirm={vi.fn()}
          topupAmount={2000}
          paymentAmount={2000}
          paymentMethod={{ name: '支付宝', type: 'alipay' }}
          calculating={false}
          processing={false}
          feeBreakdown={{ pay: 2000, fee: 40, credit: 1960, rate: '2%' }}
        />
      </I18nextProvider>
    )

    expect(screen.getByText('您支付').nextSibling).toHaveTextContent('¥2,000')
    const breakdown = within(screen.getByLabelText('费用明细'))
    expect(breakdown.getByText('实付金额').nextSibling).toHaveTextContent(
      '¥2,000'
    )
    expect(breakdown.getByText('手续费（2%）').nextSibling).toHaveTextContent(
      '− ¥40'
    )
    expect(breakdown.getByText('到账金额').nextSibling).toHaveTextContent(
      '¥1,960'
    )
  })
})
