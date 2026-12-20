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
import React, { useState } from 'react'

import useDialogState from '@/hooks/use-dialog'

import type { RemoteBoard, RemoteBoardsDialogType } from '../types'

type RemoteBoardsContextType = {
  open: RemoteBoardsDialogType | null
  setOpen: (value: RemoteBoardsDialogType | null) => void
  currentRow: RemoteBoard | null
  setCurrentRow: React.Dispatch<React.SetStateAction<RemoteBoard | null>>
  // Board ID prefilled in the create drawer (e.g. a connected but
  // unregistered board); empty for a blank form.
  createBoardId: string
  setCreateBoardId: (value: string) => void
}

const RemoteBoardsContext = React.createContext<RemoteBoardsContextType | null>(
  null
)

export function RemoteBoardsProvider(props: { children: React.ReactNode }) {
  const [open, setOpen] = useDialogState<RemoteBoardsDialogType>(null)
  const [currentRow, setCurrentRow] = useState<RemoteBoard | null>(null)
  const [createBoardId, setCreateBoardId] = useState('')

  return (
    <RemoteBoardsContext
      value={{
        open,
        setOpen,
        currentRow,
        setCurrentRow,
        createBoardId,
        setCreateBoardId,
      }}
    >
      {props.children}
    </RemoteBoardsContext>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useRemoteBoards = () => {
  const context = React.useContext(RemoteBoardsContext)
  if (!context) {
    throw new Error(
      'useRemoteBoards has to be used within <RemoteBoardsProvider>'
    )
  }
  return context
}
