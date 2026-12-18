'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { Trophy, Calendar, ChevronRight, ArrowLeft, Layers, Users, Award, Clock, Plus, Trash } from 'lucide-react'
import ThemeToggle from '@/components/ThemeToggle'
import LightBackground from '@/components/LightBackground'
import Logo from '@/components/Logo'
import TableStatus from '@/components/TableStatus'
import TournamentPlayerSearch from '@/components/TournamentPlayerSearch'
import CategoryCreationForm, { CategoryDraft } from '@/components/CategoryCreationForm'

interface Tournament {
  id: number
  name: string
  date: string
  status: string
}

interface Category {
  id: number
  tournament_id: number
  name: string
  format?: 'groups' | 'bracket' | 'federico50'
  players_per_group: number
  qualified_per_group: number
  is_finished: boolean
}

export default function TournamentPage() {
  const params = useParams()
  const tournamentId = params.id as string
  const [tournament, setTournament] = useState<Tournament | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [isAdmin, setIsAdmin] = useState(false)
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [categoryError, setCategoryError] = useState('')
  const [categoryResetKey, setCategoryResetKey] = useState(0)
  const [showCategoryForm, setShowCategoryForm] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string } | null>(null)
  const [deletingCategory, setDeletingCategory] = useState<number | null>(null)

  useEffect(() => {
    setIsAdmin(!!localStorage.getItem('admin-token'))
  }, [])

  const fetchTournamentData = useCallback(async () => {
    if (!tournamentId) return
    setLoading(true)
    try {
      const [tournamentRes, categoriesRes] = await Promise.all([
        fetch(`/api/tournaments/${tournamentId}`),
        fetch(`/api/categories?tournamentId=${tournamentId}`),
      ])
      const tournamentData = await tournamentRes.json()
      const categoriesData = await categoriesRes.json()
      setTournament(tournamentData)
      setCategories(Array.isArray(categoriesData) ? categoriesData : [])
    } catch {
      setTournament(null)
      setCategories([])
    } finally {
      setLoading(false)
    }
  }, [tournamentId])

  useEffect(() => {
    fetchTournamentData()
  }, [fetchTournamentData])

  const handleCreateCategory = async (values: CategoryDraft) => {
    if (!tournamentId) return
    setCreatingCategory(true)
    setCategoryError('')
    try {
      const token = localStorage.getItem('admin-token')
      const res = await fetch('/api/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          tournament_id: Number(tournamentId),
          name: values.name,
          format: values.format,
          players: values.players,
          players_per_group: parseInt(values.players_per_group, 10),
          qualified_per_group: parseInt(values.qualified_per_group, 10),
        }),
      })

      if (!res.ok) {
        const errorData = await res.json().catch(() => null)
        setCategoryError(errorData?.error || 'Error al crear la categoría')
        return
      }

      setCategoryResetKey((prev) => prev + 1)
      setShowCategoryForm(false)
      await fetchTournamentData()
    } catch {
      setCategoryError('Error al crear la categoría')
    } finally {
      setCreatingCategory(false)
    }
  }

  const handleDeleteCategory = async (categoryId: number) => {
    if (!isAdmin || deletingCategory !== null) return

    setDeletingCategory(categoryId)
    try {
      const token = localStorage.getItem('admin-token')
      const res = await fetch(`/api/categories/${categoryId}`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

      if (!res.ok) {
        const errorData = await res.json().catch(() => null)
        alert(errorData?.error || 'No se pudo eliminar la categoría')
        return
      }

      setDeleteTarget(null)
      await fetchTournamentData()
    } catch (error) {
      console.error(error)
      alert('Error al eliminar la categoría')
    } finally {
      setDeletingCategory(null)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-10 h-10 border-2 border-cyan-500/30 border-t-cyan-500 rounded-full animate-spin" />
      </div>
    )
  }

  if (!tournament) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Trophy className="w-12 h-12 text-muted-foreground/40 mx-auto mb-3" />
          <p className="text-muted-foreground">Torneo no encontrado</p>
          <Link href="/" className="btn-primary mt-4 inline-flex">Volver al inicio</Link>
        </div>
      </div>
    )
  }

  const isActive = tournament.status === 'En curso'
  const finishedCount = categories.filter(c => c.is_finished).length

  return (
    <div className="min-h-screen bg-background relative isolate">
      <LightBackground />
      {/* Header */}
      <header className="page-header relative z-40">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Logo width={140} height={40} />
          </div>
          <Link href={isAdmin ? '/admin' : '/'} className="btn-secondary py-1.5 px-3 text-xs">
            <ArrowLeft className="w-3.5 h-3.5" />
            {isAdmin ? 'Panel Admin' : 'Inicio'}
          </Link>
          <ThemeToggle />
        </div>
      </header>

      <TableStatus tournamentId={tournamentId} isAdmin={isAdmin} />

      {/* Tournament hero */}
      <section className="relative overflow-hidden border-b border-border/50">
        <div className="absolute inset-0 bg-gradient-to-br from-cyan-500/5 via-transparent to-blue-600/5 pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
          <Link href={isAdmin ? '/admin' : '/'} className="inline-flex items-center gap-1.5 text-muted-foreground hover:text-foreground text-sm mb-6 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" />
            {isAdmin ? 'Panel Admin' : 'Todos los torneos'}
          </Link>
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <h1 className="text-3xl sm:text-4xl font-extrabold text-foreground mb-3">{tournament.name}</h1>
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Calendar className="w-4 h-4" />
                  {new Date(tournament.date).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
                </div>
                {isActive ? (
                  <span className="status-active">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    En curso
                  </span>
                ) : (
                  <span className="status-finished">
                    <Clock className="w-3 h-3" />
                    Finalizado
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="flex flex-wrap gap-4 mt-8">
            {[
              { icon: Layers, label: 'Categorías', value: categories.length, color: 'text-cyan-400' },
              { icon: Award, label: 'Finalizadas', value: finishedCount, color: 'text-emerald-400' },
              { icon: Users, label: 'En progreso', value: categories.length - finishedCount, color: 'text-amber-400' },
            ].map(({ icon: Icon, label, value, color }) => (
              <div key={label} className="flex items-center gap-3 glass-card px-4 py-3">
                <Icon className={`w-4 h-4 ${color}`} />
                <div>
                  <div className={`text-xl font-bold ${color}`}>{value}</div>
                  <div className="text-xs text-muted-foreground">{label}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Categories */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
          <h2 className="text-xl font-bold text-foreground">Categorías</h2>
          {isAdmin && (
            <button
              onClick={() => setShowCategoryForm(!showCategoryForm)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/20 hover:border-cyan-500/40 text-cyan-400 text-sm font-medium transition-all hover:bg-cyan-500/15"
            >
              <Plus className="w-4 h-4" />
              {showCategoryForm ? 'Cancelar' : 'Agregar categoría'}
            </button>
          )}
        </div>

        {isAdmin && showCategoryForm && (
          <div className="mb-6 animate-in fade-in slide-in-from-top-2 duration-300">
            <CategoryCreationForm
              onSubmit={handleCreateCategory}
              isSubmitting={creatingCategory}
              error={categoryError}
              resetKey={categoryResetKey}
              title="Agregar nueva categoría"
              submitLabel="Agregar categoría al torneo"
            />
          </div>
        )}

        {categories.length === 0 ? (
          <div className="glass-card flex flex-col items-center justify-center py-20 gap-4">
            <Layers className="w-12 h-12 text-muted-foreground/40" />
            <p className="text-muted-foreground">No hay categorías en este torneo</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {categories.map((cat, i) => (
              <div
                key={cat.id}
                className="group glass-card p-5 hover:border-cyan-500/30 hover:glow-cyan transition-all duration-300 animate-fade-in"
                style={{ animationDelay: `${i * 0.06}s`, opacity: 0 }}
              >
                <Link
                  href={
                    cat.format === 'bracket'
                      ? `/tournament/${tournamentId}/category/${cat.id}/bracket`
                      : `/tournament/${tournamentId}/category/${cat.id}`
                  }
                  className="space-y-4 block"
                  onClick={(event) => {
                    if (deletingCategory === cat.id) event.preventDefault()
                  }}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-600/20 border border-cyan-500/20 flex items-center justify-center group-hover:from-cyan-500/30 transition-all">
                      <Layers className="w-5 h-5 text-cyan-400" />
                    </div>
                    {cat.is_finished ? (
                      <span className="status-finished">
                        <Award className="w-3 h-3" />
                        Finalizada
                      </span>
                    ) : (
                      <span className="status-active">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        Activa
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-foreground text-base mb-3 group-hover:text-cyan-400 transition-colors">
                    {cat.name}
                  </h3>
                  <div className="space-y-1.5 mb-4">
                    {cat.format === 'bracket' ? (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Formato</span>
                        <span className="font-semibold text-cyan-400">Llave directa (ITTF)</span>
                      </div>
                    ) : cat.format === 'federico50' ? (
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">Jugadores por grupo</span>
                        <span className="font-semibold text-foreground">{cat.players_per_group}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Jugadores por grupo</span>
                          <span className="font-semibold text-foreground">{cat.players_per_group}</span>
                        </div>
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">Clasificados por grupo</span>
                          <span className="font-semibold text-foreground">{cat.qualified_per_group}</span>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-border/50">
                    <span className="text-xs text-muted-foreground">Ver categoría</span>
                    <ChevronRight className="w-4 h-4 text-muted-foreground group-hover:text-cyan-400 group-hover:translate-x-1 transition-all" />
                  </div>
                </Link>
                {isAdmin && (
                  <div className="pt-4 border-t border-border/50 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget({ id: cat.id, name: cat.name })}
                      disabled={deletingCategory === cat.id}
                      className="inline-flex items-center justify-center rounded-full border border-border/60 bg-background/90 text-muted-foreground hover:bg-destructive/10 transition-colors duration-200 w-9 h-9"
                      title={`Eliminar categoría ${cat.name}`}
                    >
                      <Trash className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {deleteTarget && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center px-4 bg-background/80 backdrop-blur-sm animate-fade-in">
          <div className="w-full max-w-lg glass-card p-8 border border-border/20 animate-scale-in">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-11 h-11 rounded-xl bg-destructive/10 flex items-center justify-center text-destructive">
                <Trash className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-foreground">Eliminar categoría</h3>
                <p className="text-sm text-muted-foreground">
                  ¿Estás seguro de eliminar la categoría <span className="font-semibold text-foreground">{deleteTarget.name}</span>? Esto borrará todos los datos asociados.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-2xl bg-secondary/60 p-4 border border-border/40">
                <p className="text-sm text-muted-foreground">Esta acción es irreversible. Solo el administrador puede hacerla.</p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 sm:justify-end">
                <button
                  type="button"
                  onClick={() => setDeleteTarget(null)}
                  className="flex-1 sm:flex-none px-4 py-3 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-medium transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => deleteTarget && handleDeleteCategory(deleteTarget.id)}
                  disabled={deletingCategory !== null}
                  className="flex-1 sm:flex-none px-4 py-3 rounded-xl bg-destructive text-destructive-foreground font-bold hover:bg-destructive/80 transition-all disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {deletingCategory === deleteTarget.id ? 'Eliminando...' : 'Confirmar eliminación'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <TournamentPlayerSearch tournamentId={tournamentId} />
    </div>
  )
}
