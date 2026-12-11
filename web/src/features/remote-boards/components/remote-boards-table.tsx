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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import {
  DISABLED_ROW_DESKTOP,
  DISABLED_ROW_MOBILE,
  DataTablePage,
  useDataTable,
} from '@/components/data-table'
import { useMediaQuery } from '@/hooks'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { createServerError } from '@/lib/server-error-message'

import { getRemoteBoards } from '../api'
import { REMOTE_BOARD_STATUS, REMOTE_BOARDS_QUERY_KEY } from '../constants'
import { useRemoteBoardsColumns } from './remote-boards-columns'

const route = getRouteApi('/_authenticated/remote-boards/')

export function RemoteBoardsTable() {
  const { t } = useTranslation()
  const columns = useRemoteBoardsColumns()
  const isMobile = useMediaQuery('(max-width: 640px)')

  const {
    globalFilter,
    onGlobalFilterChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search: route.useSearch(),
    navigate: route.useNavigate(),
    pagination: { defaultPage: 1, defaultPageSize: isMobile ? 10 : 20 },
    globalFilter: { enabled: true, key: 'filter' },
  })

  const keyword = globalFilter?.trim() ?? ''

  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      ...REMOTE_BOARDS_QUERY_KEY,
      pagination.pageIndex + 1,
      pagination.pageSize,
      keyword,
    ],
    queryFn: async () => {
      const result = await getRemoteBoards({
        p: pagination.pageIndex + 1,
        page_size: pagination.pageSize,
        keyword,
      })
      if (!result.success) {
        throw createServerError(result, t('Failed to load remote boards'))
      }
      return {
        items: result.data?.items ?? [],
        total: result.data?.total ?? 0,
      }
    },
    placeholderData: (previousData) => previousData,
  })

  const { table } = useDataTable({
    data: data?.items ?? [],
    columns,
    getRowId: (row) => row.board_id,
    globalFilter,
    pagination,
    onPaginationChange,
    onGlobalFilterChange,
    manualPagination: true,
    manualFiltering: true,
    totalCount: data?.total ?? 0,
    ensurePageInRange,
  })

  return (
    <DataTablePage
      table={table}
      columns={columns}
      isLoading={isLoading}
      isFetching={isFetching}
      emptyTitle={t('No remote boards found')}
      emptyDescription={t('Register a board to get started.')}
      skeletonKeyPrefix='remote-boards-skeleton'
      applyHeaderSize
      toolbarProps={{
        searchPlaceholder: t('Filter by board ID or name...'),
        searchDebounceMs: 500,
      }}
      getRowClassName={(row, helpers) => {
        if (row.original.status === REMOTE_BOARD_STATUS.ACTIVE) return undefined
        return helpers.isMobile ? DISABLED_ROW_MOBILE : DISABLED_ROW_DESKTOP
      }}
    />
  )
}
