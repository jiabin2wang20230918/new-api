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
import { afterEach, expect, it } from 'vitest'

import { Features } from '../sections/features'

afterEach(() => {
  cleanup()
})

it('gives the section heading room for one desktop line and balances any wrap so no single character is orphaned', () => {
  render(<Features />)

  const heading = screen.getByRole('heading', {
    level: 2,
    name: 'Official direct access, usable in China, clear billing',
  })

  // 18 CJK characters at md:text-3xl (30px) need ~540px; max-w-lg (512px)
  // pushed the last character onto its own line at 1440px desktop width.
  expect(heading).toHaveClass('text-balance')
  expect(heading.parentElement).toHaveClass('max-w-2xl')
  expect(heading.parentElement).not.toHaveClass('max-w-lg')
})
