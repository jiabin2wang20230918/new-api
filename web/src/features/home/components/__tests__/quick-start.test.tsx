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
import { createInstance, type i18n as I18n } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, expect, it } from 'vitest'

import zh from '@/i18n/locales/zh.json'
import { STATUS_QUERY_KEY, type StatusData } from '@/lib/status-query'

import { QuickStart } from '../sections/quick-start'

let client: QueryClient
let i18n: I18n

beforeEach(async () => {
  localStorage.clear()
  client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false } },
  })
  i18n = createInstance()
  await i18n.init({
    lng: 'zh',
    fallbackLng: 'zh',
    nsSeparator: false,
    resources: { zh },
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

it('points to the docs for client setup without inline config', () => {
  const { container } = renderQuickStart({})

  expect(
    screen.getByRole('heading', { level: 2, name: '常用工具接入见文档' })
  ).toBeInTheDocument()
  expect(
    screen.getByText(
      'Claude Code、Codex、Gemini CLI、Cherry Studio、Cursor、CC Switch 等客户端的具体配置见文档。'
    )
  ).toBeInTheDocument()
  // Setup details live in the docs: no code blocks, copy buttons, or keys.
  expect(container.querySelector('pre, code')).toBeNull()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  const text = container.textContent ?? ''
  expect(text).not.toMatch(/ANTHROPIC_|TOKENLINK_API_KEY|config\.toml|\/v1/)
  expect(text).not.toMatch(/sk-[\w-]+/)
})

it.each([
  {
    status: { docs_link: 'https://docs.example.com' },
    href: 'https://docs.example.com',
  },
  { status: { docs_link: '  ' }, href: 'https://docs.tokenlink.one' },
  { status: {}, href: 'https://docs.tokenlink.one' },
])(
  'links the full docs to $href when docs_link is $status.docs_link',
  ({ status, href }) => {
    renderQuickStart(status)

    // Base UI Button keeps role="button" on the rendered <a>.
    const link = screen.getByRole('button', { name: '查看完整文档' })
    expect(link).toHaveAttribute('href', href)
    expect(link).toHaveAttribute('target', '_blank')
  }
)
