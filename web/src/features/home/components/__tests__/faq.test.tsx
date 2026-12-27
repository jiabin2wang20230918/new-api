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
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it } from 'vitest'

import en from '@/i18n/locales/en.json'
import fr from '@/i18n/locales/fr.json'
import ja from '@/i18n/locales/ja.json'
import ru from '@/i18n/locales/ru.json'
import vi from '@/i18n/locales/vi.json'
import zhTW from '@/i18n/locales/zh-TW.json'
import zh from '@/i18n/locales/zh.json'
import { STATUS_QUERY_KEY, type StatusData } from '@/lib/status-query'

import { FAQ } from '../sections/faq'

const PAYMENT_QUESTION =
  'How do I top up, and which payment methods are supported?'
const PAYMENT_ANSWER =
  'Sign in and open the top-up page in the console to see the online payment and redemption code options currently available.'
const HARD_CODED_PAYMENT_BRANDS = /wechat|alipay|微信|支付宝|支付寶/i

let client: QueryClient

beforeEach(() => {
  localStorage.clear()
  client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  localStorage.clear()
})

function renderFAQ(status: StatusData) {
  client.setQueryData(STATUS_QUERY_KEY, status)
  return render(
    <QueryClientProvider client={client}>
      <FAQ />
    </QueryClientProvider>
  )
}

it('shows six built-in questions and expands the payment answer when no admin FAQ is configured', async () => {
  const user = userEvent.setup()
  renderFAQ({})

  expect(
    screen.getByRole('heading', { name: 'Questions before you top up' })
  ).toBeVisible()
  expect(screen.getAllByRole('button')).toHaveLength(6)
  const trigger = screen.getByRole('button', { name: PAYMENT_QUESTION })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')

  await user.click(trigger)

  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText(PAYMENT_ANSWER)).toBeVisible()
})

it('separates the non-expiring wallet balance from API keys that can expire', async () => {
  const user = userEvent.setup()
  renderFAQ({})

  await user.click(
    screen.getByRole('button', { name: 'Does my balance expire?' })
  )

  expect(
    await screen.findByText(
      'Your wallet balance has no expiry date and is not cleared over time. API keys (tokens) are different: you can set an expiry date when creating one. Subscription plans, if any, follow their own validity periods.'
    )
  ).toBeVisible()
})

it('renders the Chinese payment answer that points to the top-up page', async () => {
  const user = userEvent.setup()
  // Scope the Chinese instance to this render through I18nextProvider only.
  // `.use(initReactI18next)` would make it react-i18next's global default and
  // leak Chinese into later tests that render without a provider.
  const i18n = createInstance()
  await i18n.init({
    lng: 'zh',
    fallbackLng: false,
    nsSeparator: false,
    resources: { zh },
    interpolation: { escapeValue: false },
  })
  client.setQueryData(STATUS_QUERY_KEY, {})
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <FAQ />
      </QueryClientProvider>
    </I18nextProvider>
  )

  await user.click(
    screen.getByRole('button', { name: '如何充值？支持哪些支付方式？' })
  )

  expect(
    await screen.findByText(
      '登录后在控制台充值页查看当前支持的在线支付与兑换码方式。'
    )
  ).toBeVisible()
})

const LOCALES: Record<string, { translation: Record<string, string> }> = {
  en,
  fr,
  ja,
  ru,
  vi,
  'zh-TW': zhTW,
  zh,
}

it.each(Object.entries(LOCALES))(
  'keeps the %s payment FAQ free of hard-coded payment brands',
  (_lng, locale) => {
    const dictionary = locale.translation

    expect(dictionary[PAYMENT_QUESTION]).toBeTruthy()
    expect(dictionary[PAYMENT_ANSWER]).toBeTruthy()
    expect(dictionary[PAYMENT_ANSWER]).not.toMatch(HARD_CODED_PAYMENT_BRANDS)
  }
)

it('prefers the admin FAQ when it is enabled and has entries', () => {
  renderFAQ({
    faq_enabled: true,
    faq: [{ id: 7, question: 'Admin question', answer: 'Admin answer' }],
  })

  expect(screen.getAllByRole('button')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Admin question' })).toBeVisible()
  expect(
    screen.queryByRole('button', { name: PAYMENT_QUESTION })
  ).not.toBeInTheDocument()
})

it.each([
  {
    case: 'disabled',
    status: {
      faq_enabled: false,
      faq: [{ id: 7, question: 'Admin question', answer: 'Admin answer' }],
    },
  },
  { case: 'empty', status: { faq_enabled: true, faq: [] } },
  {
    case: 'blank',
    status: { faq_enabled: true, faq: [{ question: ' ', answer: '' }] },
  },
])(
  'falls back to the built-in questions when the admin FAQ is $case',
  ({ status }) => {
    renderFAQ(status)

    expect(screen.getAllByRole('button')).toHaveLength(6)
    expect(
      screen.getByRole('button', { name: PAYMENT_QUESTION })
    ).toBeVisible()
  }
)
