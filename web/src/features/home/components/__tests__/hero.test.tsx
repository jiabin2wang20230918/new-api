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
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen, within } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it } from 'vitest'

import zh from '@/i18n/locales/zh.json'
import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { Hero } from '../sections/hero'

let client: QueryClient

beforeEach(() => {
  localStorage.clear()
  client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  })
  client.setQueryData(STATUS_QUERY_KEY, {})
})

afterEach(() => {
  cleanup()
  client.clear()
  localStorage.clear()
})

function renderHero(isAuthenticated: boolean) {
  const root = createRootRoute({
    component: () => <Hero isAuthenticated={isAuthenticated} />,
  })
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
}

// The CTAs are <a> elements rendered through Base UI Button, which keeps
// role="button" on them, so they are queried by that role and their href.

it('sends signed-out visitors to sign in with no sign-up or pricing call to action', async () => {
  const { container } = renderHero(false)

  const signIn = await screen.findByRole('button', {
    name: 'Sign in to the console',
  })
  expect(signIn).toHaveAttribute('href', '/sign-in')
  expect(container.querySelector('a[href="/sign-up"]')).toBeNull()
  expect(container.querySelector('a[href="/pricing"]')).toBeNull()
  expect(screen.getByRole('button', { name: 'Docs' })).toHaveAttribute(
    'href',
    'https://docs.tokenlink.one'
  )
  const title = screen.getByRole('heading', { level: 1 })
  expect(title).toHaveTextContent('One API,')
  expect(title).toHaveTextContent(/for mainstream AI models$/)
  // The title must not present the example vendors as the complete supply.
  expect(title).not.toHaveTextContent(/GPT|Gemini|Claude|three/i)
  const points = screen.getByText('Usage records').closest('ul') as HTMLElement
  expect(
    within(points)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  ).toEqual(['Unified API', 'Official models', 'Usage records'])
  expect(container.textContent).not.toMatch(/VPN|pay as you go|sign up/i)
})

it('shows the neutral business title and tags without consumer promotion when the language is zh', async () => {
  const zhI18n = createInstance()
  await zhI18n.init({
    lng: 'zh',
    fallbackLng: 'zh',
    nsSeparator: false,
    resources: { zh },
    interpolation: { escapeValue: false },
  })
  const root = createRootRoute({
    component: () => (
      <I18nextProvider i18n={zhI18n}>
        <Hero isAuthenticated={false} />
      </I18nextProvider>
    ),
  })
  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const { container } = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )

  const title = await screen.findByRole('heading', { level: 1 })
  // The space between the two halves only exists for the accessible name.
  expect(title).toHaveTextContent(/^统一接口，\s?接入主流大模型$/)
  const points = screen.getByText('用量记录').closest('ul') as HTMLElement
  expect(
    within(points)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  ).toEqual(['统一接口', '官方模型', '用量记录'])
  expect(screen.getByRole('button', { name: '登录控制台' })).toHaveAttribute(
    'href',
    '/sign-in'
  )
  expect(container.textContent).not.toMatch(
    /翻墙|国内直连|注册|充值|按量付费|满血|纯血/
  )
})

it('keeps signed-in users on the dashboard route', async () => {
  renderHero(true)

  expect(
    await screen.findByRole('button', { name: 'Go to Dashboard' })
  ).toHaveAttribute('href', '/dashboard')
  expect(
    screen.queryByRole('button', { name: 'Sign in to the console' })
  ).toBeNull()
})
