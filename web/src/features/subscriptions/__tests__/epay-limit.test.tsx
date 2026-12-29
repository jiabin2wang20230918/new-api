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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import zh from '@/i18n/locales/zh.json'

import { SubscriptionPurchaseDialog } from '../components/dialogs/subscription-purchase-dialog'
import type { PlanRecord } from '../types'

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

function renderDialog(priceAmount: number) {
  const plan = {
    plan: {
      id: 1,
      title: 'Pro',
      price_amount: priceAmount,
      duration_unit: 'month',
      duration_value: 1,
      total_amount: 1000,
      enabled: true,
    },
  } as unknown as PlanRecord
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nextProvider i18n={i18n}>
        <SubscriptionPurchaseDialog
          open
          onOpenChange={vi.fn()}
          plan={plan}
          enableOnlineTopUp
          epayMethods={[{ name: 'Alipay', type: 'alipay' }]}
          epayMaxPayMoney={2000}
        />
      </I18nextProvider>
    </QueryClientProvider>
  )
}

it.each([1999.99, 2000])(
  'allows the Epay payment of a plan priced %s',
  async (price) => {
    renderDialog(price)

    expect(await screen.findByRole('button', { name: '支付' })).toBeEnabled()
    expect(screen.queryByText(/单笔支付金额不能超过/)).not.toBeInTheDocument()
  }
)

it('blocks the Epay payment of a plan priced above the limit', async () => {
  renderDialog(2000.01)

  expect(await screen.findByRole('button', { name: '支付' })).toBeDisabled()
  expect(screen.getByText('单笔支付金额不能超过 ¥2,000')).toBeVisible()
})
