'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Search, X, Users, RefreshCw } from 'lucide-react'

interface TournamentPlayerEntry {
  id: number
  name: string
  categoryId: number
  categoryName: string
  cuadro: string
}

interface TournamentPlayerSearchProps {
  tournamentId: string | number
}

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function renderHighlightedName(name: string, query: string) {
  const tokens = normalizeText(query)
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  if (tokens.length === 0) return name

  const chars = Array.from(name)
  const normChars = chars.map((ch) => normalizeText(ch))

  // Build flat normalized string and map each normalized index back to original char index
  let flatNorm = ''
  const normToOrigIdx: number[] = []
  normChars.forEach((nc, origIdx) => {
    for (let i = 0; i < nc.length; i++) {
      flatNorm += nc[i]
      normToOrigIdx.push(origIdx)
    }
  })

  const highlighted = new Array<boolean>(chars.length).fill(false)

  for (const token of tokens) {
    let start = 0
    while (start < flatNorm.length) {
      const idx = flatNorm.indexOf(token, start)
      if (idx === -1) break
      for (let i = idx; i < idx + token.length; i++) {
        const origIdx = normToOrigIdx[i]
        if (origIdx !== undefined) highlighted[origIdx] = true
      }
      start = idx + token.length
    }
  }

  const segments: Array<{ text: string; match: boolean }> = []
  chars.forEach((ch, i) => {
    const match = highlighted[i]
    const last = segments[segments.length - 1]
    if (last && last.match === match) {
      last.text += ch
    } else {
      segments.push({ text: ch, match })
    }
  })

  return segments.map((seg, i) =>
    seg.match ? (
      <span
        key={i}
        className="text-primary font-bold bg-primary/15 rounded-[2px]"
      >
        {seg.text}
      </span>
    ) : (
      <span key={i}>{seg.text}</span>
    )
  )
}

export default function TournamentPlayerSearch({
  tournamentId,
}: TournamentPlayerSearchProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [players, setPlayers] = useState<TournamentPlayerEntry[]>([])
  const [tournamentExists, setTournamentExists] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hasLoaded, setHasLoaded] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const fetchPlayers = useCallback(async () => {
    if (!tournamentId) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/tournaments/${tournamentId}/players`, {
        cache: 'no-store',
      })
      if (res.status === 404 || res.status === 400) {
        setTournamentExists(false)
        setPlayers([])
        return
      }
      if (!res.ok) {
        throw new Error('No se pudieron cargar los participantes')
      }
      const data = await res.json()
      setTournamentExists(true)
      setPlayers(Array.isArray(data.players) ? data.players : [])
      setHasLoaded(true)
    } catch {
      setError('No se pudo cargar la lista de participantes')
    } finally {
      setLoading(false)
    }
  }, [tournamentId])

  // Initial fetch to verify tournament exists and warm data
  useEffect(() => {
    setQuery('')
    setIsOpen(false)
    setHasLoaded(false)
    fetchPlayers()
  }, [fetchPlayers])

  // Refresh data and focus input whenever opened
  useEffect(() => {
    if (!isOpen) return
    fetchPlayers()
    const timer = setTimeout(() => {
      inputRef.current?.focus()
    }, 50)
    return () => clearTimeout(timer)
  }, [isOpen, fetchPlayers])

  // Close when clicking outside
  useEffect(() => {
    if (!isOpen) return
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [isOpen])

  const filteredPlayers = useMemo(() => {
    const trimmed = normalizeText(query).trim()
    if (!trimmed) return []
    const tokens = trimmed.split(/\s+/).filter(Boolean)
    return players.filter((p) => {
      const normalizedName = normalizeText(p.name)
      return tokens.every((token) => normalizedName.includes(token))
    })
  }, [players, query])

  if (!tournamentExists) return null

  const hasQuery = query.trim().length > 0

  return (
    <div
      ref={containerRef}
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-[45] flex flex-col items-end"
    >
      {isOpen && (
        <div
          role="dialog"
          aria-label="Buscador de participantes del torneo"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[440px] max-h-[70vh] flex flex-col rounded-2xl bg-card/95 backdrop-blur-xl border border-primary/30 shadow-2xl shadow-black/30 glow-cyan overflow-hidden animate-fade-in"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-border/60 bg-secondary/40">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-primary/25 flex items-center justify-center shrink-0">
                <Search className="w-4 h-4 text-primary" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-foreground leading-tight">
                  Buscar participante
                </h3>
                <p className="text-[11px] text-muted-foreground truncate">
                  {hasLoaded
                    ? `${players.length} ${players.length === 1 ? 'inscripción' : 'inscripciones'} en este torneo`
                    : 'Cargando participantes...'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="w-8 h-8 rounded-lg bg-secondary/80 hover:bg-secondary border border-border/60 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors shrink-0"
              aria-label="Cerrar buscador"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search input */}
          <form
            onSubmit={(e) => e.preventDefault()}
            className="p-3 border-b border-border/50 bg-background/40"
          >
            <div className="relative flex items-center">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                  } else if (e.key === 'Escape') {
                    if (query) {
                      setQuery('')
                    } else {
                      setIsOpen(false)
                    }
                  }
                }}
                placeholder="Escribe un nombre o apellido..."
                autoComplete="off"
                spellCheck={false}
                className="input-field pl-9 pr-9 py-2 text-sm"
                aria-label="Buscar por nombre del participante"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('')
                    inputRef.current?.focus()
                  }}
                  className="absolute right-2.5 w-5 h-5 rounded-full bg-muted-foreground/20 hover:bg-muted-foreground/30 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors"
                  aria-label="Limpiar búsqueda"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </form>

          {/* Results area */}
          <div className="flex-1 overflow-y-auto min-h-[140px] max-h-[45vh]">
            {loading && !hasLoaded ? (
              <div className="flex flex-col items-center justify-center py-10 gap-2.5">
                <div className="w-6 h-6 border-2 border-cyan-500/30 border-t-cyan-500 rounded-full animate-spin" />
                <p className="text-xs text-muted-foreground">
                  Cargando participantes...
                </p>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-center gap-3">
                <p className="text-xs text-red-400">{error}</p>
                <button
                  type="button"
                  onClick={fetchPlayers}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Reintentar
                </button>
              </div>
            ) : !hasQuery ? (
              <div className="flex flex-col items-center justify-center py-10 px-6 text-center gap-2">
                <div className="w-10 h-10 rounded-xl bg-secondary/80 border border-border/60 flex items-center justify-center">
                  <Users className="w-5 h-5 text-muted-foreground/70" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  Encuentra categoría y cuadro al instante
                </p>
                <p className="text-xs text-muted-foreground">
                  Empieza a escribir cualquier parte del nombre para ver los resultados aquí mismo.
                </p>
              </div>
            ) : filteredPlayers.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 px-6 text-center gap-1.5">
                <p className="text-sm font-medium text-foreground">
                  Sin resultados
                </p>
                <p className="text-xs text-muted-foreground">
                  No se encontró ningún participante con{' '}
                  <span className="font-semibold text-foreground">
                    &ldquo;{query.trim()}&rdquo;
                  </span>{' '}
                  en este torneo.
                </p>
              </div>
            ) : (
              <div>
                {/* Column headers */}
                <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] gap-2 px-4 py-2 bg-secondary/90 backdrop-blur-sm border-b border-border/60">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Nombre
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Categoría
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground text-right min-w-[78px]">
                    Cuadro
                  </span>
                </div>

                {/* Rows */}
                <ul className="divide-y divide-border/40">
                  {filteredPlayers.map((player) => (
                    <li
                      key={`${player.id}-${player.categoryId}-${player.cuadro}`}
                      className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-2 px-4 py-2.5 hover:bg-secondary/40 transition-colors"
                    >
                      <span
                        className="text-sm font-medium text-foreground truncate"
                        title={player.name}
                      >
                        {renderHighlightedName(player.name, query)}
                      </span>
                      <span
                        className="text-xs text-muted-foreground font-medium truncate"
                        title={player.categoryName}
                      >
                        {player.categoryName}
                      </span>
                      <span
                        className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-primary/10 text-primary border border-primary/25 whitespace-nowrap min-w-[78px]"
                        title={player.cuadro}
                      >
                        {player.cuadro}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer counter when searching */}
          {hasQuery && !error && (
            <div className="px-4 py-2 border-t border-border/50 bg-secondary/30 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>
                {filteredPlayers.length}{' '}
                {filteredPlayers.length === 1 ? 'resultado' : 'resultados'}
              </span>
              {loading && (
                <span className="inline-flex items-center gap-1.5 text-primary">
                  <span className="w-2.5 h-2.5 border border-primary/40 border-t-primary rounded-full animate-spin" />
                  Actualizando
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Floating toggle button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`group inline-flex items-center gap-2.5 px-4 py-3 rounded-full font-semibold text-sm transition-all duration-200 border ${
          isOpen
            ? 'bg-secondary hover:bg-secondary/90 text-foreground border-border shadow-xl shadow-black/25'
            : 'bg-cyan-500 hover:bg-cyan-400 text-slate-900 border-cyan-400/50 shadow-xl shadow-cyan-500/30 hover:shadow-cyan-400/40 hover:-translate-y-0.5 active:translate-y-0'
        }`}
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Cerrar buscador de participantes' : 'Abrir buscador de participantes'}
      >
        {isOpen ? (
          <>
            <X className="w-4 h-4" />
            <span>Cerrar</span>
          </>
        ) : (
          <>
            <Search className="w-4 h-4 transition-transform duration-200 group-hover:scale-110" />
            <span>Buscar jugador</span>
          </>
        )}
      </button>
    </div>
  )
}
