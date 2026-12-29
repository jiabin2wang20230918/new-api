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
import { render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import zh from '@/i18n/locales/zh.json'

import { RechargeFormCard } from '../components/recharge-form-card'
import type { PresetAmount, TopupInfo } from '../types'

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

// Production configuration: Price and USD exchange rate 7.3, the default
// presets as /api/user/topup/info now limits them, two Epay methods.
const topupInfo: TopupInfo = {
  enable_online_topup: true,
  enable_stripe_topup: true,
  pay_methods: [
    { name: 'Alipay', type: 'alipay', min_topup: 20, max_topup: 273 },
    { name: 'Stripe', type: 'stripe', min_topup: 1, max_topup: 0 },
  ],
  min_topup: 1,
  stripe_min_topup: 1,
  amount_options: [10, 20, 50, 100, 200, 273],
  discount: {},
  epay_max_topup: 273,
  epay_max_pay_money: 2000,
}

function renderCard(topupAmount: number, presetAmounts: PresetAmount[]) {
  render(
    <I18nextProvider i18n={i18n}>
      <RechargeFormCard
        topupInfo={topupInfo}
        presetAmounts={presetAmounts}
        selectedPreset={null}
        topupAmount={topupAmount}
        paymentAmount={topupAmount * 7.3}
        priceRatio={7.3}
        usdExchangeRate={7.3}
        calculating={false}
        paymentLoading={null}
        redemptionCode=''
        redeeming={false}
        onSelectPreset={vi.fn()}
        onTopupAmountChange={vi.fn()}
        onPaymentMethodSelect={vi.fn()}
        onRedemptionCodeChange={vi.fn()}
        onRedeem={vi.fn()}
      />
    </I18nextProvider>
  )
}

const limitedPresets = topupInfo.amount_options.map((value) => ({ value }))

describe('Epay single-order limit on the recharge card', () => {
  it('shows the top preset as 1,992.9 to pay instead of 3,650', () => {
    renderCard(20, limitedPresets)

    expect(screen.getByRole('button', { name: /^1,992\.9/ })).toHaveTextContent(
      '支付 1,992.9'
    )
    expect(screen.queryByText('3,650')).not.toBeInTheDocument()
  })

  it.each([20, 273])(
    'keeps the Epay method enabled for a custom amount of %i',
    (amount) => {
      renderCard(amount, limitedPresets)

      expect(screen.getByRole('button', { name: 'Alipay' })).toBeEnabled()
    }
  )

  it('disables only the Epay method for a custom amount above the limit', () => {
    renderCard(274, limitedPresets)

    const alipay = screen.getByRole('button', {
      name: 'Alipay. 单笔支付金额不能超过 ¥2,000',
    })
    expect(alipay).toBeDisabled()
    expect(alipay).toHaveTextContent('最高 ¥2,000')
    expect(screen.getByRole('button', { name: 'Stripe' })).toBeEnabled()
  })

  it('keeps the Epay method enabled for a discounted preset the server allowed', () => {
    renderCard(300, [...limitedPresets, { value: 300, discount: 0.5 }])

    expect(screen.getByRole('button', { name: 'Alipay' })).toBeEnabled()
  })
})
