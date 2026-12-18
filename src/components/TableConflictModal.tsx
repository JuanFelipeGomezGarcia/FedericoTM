'use client'

import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'

export interface TableConflictItem {
  player: string
  tableNumber: number
  categoryName?: string | null
  groupName?: string | null
}

export interface TableConflictState {
  message?: string
  conflicts: TableConflictItem[]
}

interface TableConflictModalProps {
  conflict: TableConflictState | null
  onClose: () => void
}

export default function TableConflictModal({
  conflict,
  onClose,
}: TableConflictModalProps) {
  useEffect(() => {
    if (!conflict) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [conflict, onClose])

  if (!conflict) return null

  const items = conflict.conflicts
  const isMultiple = items.length > 1

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="table-conflict-title"
      className="fixed inset-0 z-[2000] flex items-center justify-center px-4 bg-background/75 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-sm rounded-2xl bg-card/95 backdrop-blur-xl border border-amber-500/35 shadow-2xl shadow-black/40 p-5 animate-fade-in">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
            </div>
            <div className="min-w-0">
              <h3
                id="table-conflict-title"
                className="text-base font-bold text-foreground leading-tight"
              >
                {isMultiple ? 'Jugadores en otra mesa' : 'Jugador en otra mesa'}
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                No se pudo asignar el partido
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar alerta"
            className="w-8 h-8 rounded-lg bg-secondary/80 hover:bg-secondary border border-border/60 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Conflict details */}
        {items.length > 0 ? (
          <div className="space-y-2 mb-4">
            {items.map((item, idx) => (
              <div
                key={`${item.player}-${item.tableNumber}-${idx}`}
                className="flex items-center justify-between gap-3 rounded-xl bg-secondary/70 border border-border/60 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-bold text-foreground truncate">
                    {item.player}
                  </p>
                  {(item.categoryName || item.groupName) && (
                    <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                      {[item.categoryName, item.groupName]
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-500/15 text-red-500 border border-red-500/30 whitespace-nowrap shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                  Mesa {item.tableNumber}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl bg-secondary/70 border border-border/60 px-3.5 py-3 mb-4">
            <p className="text-sm text-foreground">
              {conflict.message ||
                'Uno de los jugadores ya se encuentra jugando en otra mesa.'}
            </p>
          </div>
        )}

        <p className="text-xs text-muted-foreground mb-4 leading-relaxed">
          {isMultiple
            ? 'Estos jugadores ya están disputando otro partido en este momento.'
            : 'Este jugador ya está disputando otro partido en este momento.'}
        </p>

        <button
          type="button"
          onClick={onClose}
          className="btn-primary w-full py-2.5 text-sm"
        >
          Entendido
        </button>
      </div>
    </div>
  )
}
