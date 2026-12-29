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
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { STATUS_QUERY_KEY } from '@/lib/status-query'

import { CTA } from '../sections/cta'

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

function renderCTA(isAuthenticated: boolean) {
  const root = createRootRoute({
    component: () => <CTA isAuthenticated={isAuthenticated} />,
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

it('offers sign in and docs, without sign-up, pricing or top-up prompts, to signed-out visitors', async () => {
  const { container } = renderCTA(false)

  // Base UI Button keeps role="button" on the rendered <a>.
  expect(
    await screen.findByRole('button', { name: 'Sign in to the console' })
  ).toHaveAttribute('href', '/sign-in')
  expect(screen.getByRole('button', { name: 'Docs' })).toBeInTheDocument()
  expect(container.querySelector('a[href="/sign-up"]')).toBeNull()
  expect(container.querySelector('a[href="/pricing"]')).toBeNull()
  expect(container.textContent).not.toMatch(/VPN|top-up|pay only/i)
})

it('renders nothing for signed-in users', () => {
  // The signed-in branch returns before any router link is created.
  const { container } = render(<CTA isAuthenticated />)

  expect(container).toBeEmptyDOMElement()
})
