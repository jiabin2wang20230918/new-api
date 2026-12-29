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
import { cleanup, render, screen } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, expect, it } from 'vitest'

import zh from '@/i18n/locales/zh.json'

import { Models } from '../sections/models'

afterEach(() => {
  cleanup()
})

it('titles the models section with the multiple-vendor entry point in English', () => {
  render(<Models />)

  const heading = screen.getByRole('heading', { level: 2 })
  expect(heading).toHaveTextContent(
    'Multiple overseas model families, one direct entry point'
  )
  // The section must not present the example vendors as the complete supply.
  expect(heading).not.toHaveTextContent(/three/i)
})

it('shows the product-owner Chinese title and vendor descriptions verbatim when the language is zh', async () => {
  const zhI18n = createInstance()
  await zhI18n.init({
    lng: 'zh',
    fallbackLng: 'zh',
    nsSeparator: false,
    resources: { zh },
    interpolation: { escapeValue: false },
  })

  render(
    <I18nextProvider i18n={zhI18n}>
      <Models />
    </I18nextProvider>
  )

  const heading = screen.getByRole('heading', { level: 2 })
  expect(heading).toHaveTextContent(/^多家海外模型，一个入口直连$/)
  expect(heading).not.toHaveTextContent(/三家/)
  expect(
    screen.getByText('官方 GPT 系列，经 TokenLink 国内直连调用。')
  ).toBeInTheDocument()
  expect(
    screen.getByText('官方 Gemini 系列，不经过多级代理转接。')
  ).toBeInTheDocument()
  expect(
    screen.getByText('官方 Claude 系列，不掺入其他模型。')
  ).toBeInTheDocument()
})
