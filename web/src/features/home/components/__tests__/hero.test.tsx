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

it('sends visitors to sign-up and leads with pure, never watered-down models', async () => {
  const { container } = renderHero(false)

  const signUp = await screen.findByRole('button', {
    name: 'Sign up and pay as you go',
  })
  expect(signUp).toHaveAttribute('href', '/sign-up')
  expect(screen.queryByRole('button', { name: 'Get Started' })).toBeNull()
  const title = screen.getByRole('heading', { level: 1 })
  expect(title).toHaveTextContent('Pure models,')
  expect(title).toHaveTextContent('never watered down.')
  // The title must not present the example vendors as the complete supply.
  expect(title).not.toHaveTextContent(/GPT|Gemini|Claude|three/i)
  expect(
    screen.getByText(
      'Top global models, direct from China. No VPN, pay as you go.'
    )
  ).toBeInTheDocument()
  // The hero is about the models, not about keeping existing code.
  expect(container.textContent).not.toMatch(/existing code/i)
  const points = screen
    .getByText('100% full-strength')
    .closest('ul') as HTMLElement
  expect(
    within(points)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  ).toEqual(['100% full-strength', 'Transparent billing', 'Data security'])
  expect(screen.getByRole('button', { name: 'Docs' })).toHaveAttribute(
    'href',
    'https://docs.tokenlink.one'
  )
})

it('shows the exact Chinese title and three short tags when the language is zh', async () => {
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
  expect(title).toHaveTextContent(/^纯血模型，\s?不掺水。$/)
  const points = screen.getByText('100% 满血').closest('ul') as HTMLElement
  expect(
    within(points)
      .getAllByRole('listitem')
      .map((item) => item.textContent)
  ).toEqual(['100% 满血', '收费透明', '数据安全'])
  expect(container.textContent).not.toContain('原来的代码')
})

it('keeps signed-in users on the dashboard route', async () => {
  renderHero(true)

  expect(
    await screen.findByRole('button', { name: 'Go to Dashboard' })
  ).toHaveAttribute('href', '/dashboard')
  expect(
    screen.queryByRole('button', { name: 'Sign up and pay as you go' })
  ).toBeNull()
})
