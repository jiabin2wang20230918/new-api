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
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createInstance, type i18n as I18n } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it } from 'vitest'

import en from '@/i18n/locales/en.json'
import { STATUS_QUERY_KEY, type StatusData } from '@/lib/status-query'

import { QuickStart } from '../sections/quick-start'

let client: QueryClient
let i18n: I18n

beforeEach(async () => {
  localStorage.clear()
  client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  })
  // Match the app's interpolation settings (src/i18n/config.ts): React already
  // escapes output, so i18next must not HTML-escape interpolated values such
  // as the `/` in `Copy ~/.codex/config.toml`.
  i18n = createInstance()
  await i18n.init({
    lng: 'en',
    fallbackLng: 'en',
    nsSeparator: false,
    resources: { en },
    interpolation: { escapeValue: false },
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  localStorage.clear()
})

function renderQuickStart(status: StatusData) {
  client.setQueryData(STATUS_QUERY_KEY, status)
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}>
        <QuickStart />
      </QueryClientProvider>
    </I18nextProvider>
  )
}

it.each([
  {
    status: { server_address: 'https://api.example.com/' },
    baseUrl: 'https://api.example.com',
  },
  { status: { server_address: '  ' }, baseUrl: 'https://tokenlink.one' },
  { status: {}, baseUrl: 'https://tokenlink.one' },
])(
  'copies the Claude Code env vars without /v1 when server_address is $status.server_address',
  async ({ status, baseUrl }) => {
    const user = userEvent.setup()
    renderQuickStart(status)
    const card = screen.getByRole('article', { name: 'Claude Code' })

    await user.click(
      within(card).getByRole('button', { name: 'Copy ~/.zshrc · ~/.bashrc' })
    )

    expect(await navigator.clipboard.readText()).toBe(
      [
        `export ANTHROPIC_BASE_URL="${baseUrl}"`,
        'export ANTHROPIC_AUTH_TOKEN="sk-your-tokenlink-key"',
      ].join('\n')
    )
  }
)

it('copies a Codex config whose base URL ends with /v1 and reads TOKENLINK_API_KEY', async () => {
  const user = userEvent.setup()
  renderQuickStart({ server_address: 'https://api.example.com/' })
  const card = screen.getByRole('article', { name: 'Codex CLI' })

  await user.click(
    within(card).getByRole('button', { name: 'Copy ~/.codex/config.toml' })
  )
  expect(await navigator.clipboard.readText()).toBe(
    [
      '# ~/.codex/config.toml',
      'model = "Model name copied from the console"',
      'model_provider = "tokenlink"',
      '[model_providers.tokenlink]',
      'name = "TokenLink"',
      'base_url = "https://api.example.com/v1"',
      'env_key = "TOKENLINK_API_KEY"',
      'wire_api = "responses"',
    ].join('\n')
  )

  await user.click(within(card).getByRole('button', { name: 'Copy Shell' }))
  expect(await navigator.clipboard.readText()).toBe(
    'export TOKENLINK_API_KEY="sk-your-tokenlink-key"'
  )
})

it('shows only the placeholder key and never the ANTHROPIC_API_KEY variable', () => {
  const { container } = renderQuickStart({
    server_address: 'https://api.example.com',
  })

  const text = container.textContent ?? ''
  expect(text).not.toContain('ANTHROPIC_API_KEY')
  expect(text).toContain('ANTHROPIC_AUTH_TOKEN')
  expect(new Set(text.match(/sk-[\w-]+/g))).toEqual(
    new Set(['sk-your-tokenlink-key'])
  )
})

it.each([
  {
    status: { docs_link: 'https://docs.example.com' },
    href: 'https://docs.example.com',
  },
  { status: {}, href: 'https://docs.tokenlink.one' },
])(
  'links the full docs to $href when docs_link is $status.docs_link',
  ({ status, href }) => {
    renderQuickStart(status)

    // Base UI Button keeps role="button" on the rendered <a>.
    const link = screen.getByRole('button', { name: 'View full docs' })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('target', '_blank')
  }
)
