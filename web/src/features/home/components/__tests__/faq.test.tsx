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

const ACCOUNT_QUESTION = 'How do I get an account?'
const ACCOUNT_ANSWER =
  'Accounts are opened for business customers. Contact us to open one; if you already have an account, sign in to the console directly.'
const BUILT_IN_QUESTIONS = [
  ACCOUNT_QUESTION,
  'Which clients and tools are supported?',
  'How are API keys managed?',
  'Where can I see usage and charges?',
  'How are my data and privacy handled?',
]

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

it('shows the five built-in integration questions and expands the account answer when no admin FAQ is configured', async () => {
  const user = userEvent.setup()
  renderFAQ({})

  expect(screen.getByRole('heading', { name: 'Integration FAQ' })).toBeVisible()
  expect(
    screen.getAllByRole('button').map((button) => button.textContent)
  ).toEqual(BUILT_IN_QUESTIONS)
  const trigger = screen.getByRole('button', { name: ACCOUNT_QUESTION })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')

  await user.click(trigger)

  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(await screen.findByText(ACCOUNT_ANSWER)).toBeVisible()
})

it('asks no top-up, payment or VPN questions in the Chinese built-in FAQ', async () => {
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

  expect(screen.getByRole('heading', { name: '接入常见问题' })).toBeVisible()
  for (const button of screen.getAllByRole('button')) {
    expect(button.textContent).not.toMatch(/充值|支付|翻墙|余额/)
  }

  await user.click(screen.getByRole('button', { name: '如何开通账号？' }))

  expect(
    await screen.findByText(
      '账号面向企业客户开通。如需开通，请与我们联系；已有账号可直接登录控制台。'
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
  'translates every built-in FAQ question in %s',
  (_lng, locale) => {
    const dictionary = locale.translation

    for (const question of BUILT_IN_QUESTIONS) {
      expect(dictionary[question]).toBeTruthy()
    }
    expect(dictionary[ACCOUNT_ANSWER]).toBeTruthy()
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
    screen.queryByRole('button', { name: ACCOUNT_QUESTION })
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

    expect(screen.getAllByRole('button')).toHaveLength(
      BUILT_IN_QUESTIONS.length
    )
    expect(screen.getByRole('button', { name: ACCOUNT_QUESTION })).toBeVisible()
  }
)
