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
import type { ColumnDef, ColumnFiltersState } from '@tanstack/react-table'
import { cleanup, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { DataTableToolbar } from '../../toolbar/toolbar'
import { useDataTable } from '../use-data-table'

type Row = { id: string; status: string }

const columns: ColumnDef<Row>[] = [
  { id: 'id', accessorKey: 'id' },
  { id: 'status', accessorKey: 'status' },
]
const data: Row[] = [{ id: 'a', status: 'on' }]

function ToolbarTable() {
  const { table } = useDataTable({
    data,
    columns,
    columnVisibilityStorageKey: false,
  })
  return <DataTableToolbar table={table} searchPlaceholder='Search rows' />
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('useDataTable filter state', () => {
  it('falls back to empty filters when the caller does not control them', () => {
    const { result } = renderHook(() =>
      useDataTable({ data, columns, columnVisibilityStorageKey: false })
    )

    expect(result.current.table.getState().columnFilters).toEqual([])
    expect(result.current.table.getState().globalFilter).toBeUndefined()
  })

  it('renders the toolbar for a table without controlled column filters', () => {
    render(<ToolbarTable />)

    expect(screen.getByPlaceholderText('Search rows')).toBeInTheDocument()
  })

  it('passes controlled column and global filters through to the table state', () => {
    const columnFilters: ColumnFiltersState = [{ id: 'status', value: 'on' }]
    const { result } = renderHook(() =>
      useDataTable({
        data,
        columns,
        columnVisibilityStorageKey: false,
        columnFilters,
        globalFilter: 'a',
      })
    )

    expect(result.current.table.getState().columnFilters).toBe(columnFilters)
    expect(result.current.table.getState().globalFilter).toBe('a')
  })
})
