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
import { describe, expect, test } from 'vitest'

import { exceedsMaxTopup, generatePresetAmounts } from '../payment'

describe('generatePresetAmounts', () => {
  test('without an Epay limit keeps every multiple of the minimum', () => {
    expect(generatePresetAmounts(1).map((preset) => preset.value)).toEqual([
      1, 5, 10, 30, 50, 100, 300, 500,
    ])
  })

  test('with an Epay limit replaces larger presets by one preset at the limit', () => {
    expect(generatePresetAmounts(1, 273).map((preset) => preset.value)).toEqual(
      [1, 5, 10, 30, 50, 100, 273]
    )
  })

  test('keeps a preset equal to the Epay limit once', () => {
    expect(generatePresetAmounts(1, 300).map((preset) => preset.value)).toEqual(
      [1, 5, 10, 30, 50, 100, 300]
    )
  })
})

describe('exceedsMaxTopup', () => {
  const presets = [{ value: 100 }, { value: 300, discount: 0.5 }]

  test.each([
    { amount: 272, expected: false },
    { amount: 273, expected: false },
    { amount: 274, expected: true },
  ])(
    'custom amount $amount against a limit of 273 exceeds it: $expected',
    ({ amount, expected }) => {
      expect(exceedsMaxTopup(amount, 273, presets)).toBe(expected)
    }
  )

  test('a server-limited preset above the undiscounted limit is allowed', () => {
    expect(exceedsMaxTopup(300, 273, presets)).toBe(false)
  })

  test.each([undefined, 0])(
    'a method without a limit (%s) never exceeds it',
    (max) => {
      expect(exceedsMaxTopup(100000, max, presets)).toBe(false)
    }
  )
})
