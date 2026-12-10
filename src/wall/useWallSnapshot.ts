import type { SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useState } from 'react'
import { reconcileWall, type WallGraph, type WallSnapshot } from './wallGraph'

const REFRESH_INTERVAL_MS = 30_000
let nextChannelId = 0

type WallState = {
  graph: WallGraph | null
  offline: boolean
}

export function useWallSnapshot(supabase: SupabaseClient) {
  const [wall, setWall] = useState<WallState>({ graph: null, offline: false })

  useEffect(() => {
    const lifetime = new AbortController()
    let graph: WallGraph | null = null
    let loading = false
    let refreshPending = false
    setWall({ graph, offline: false })

    // Coalesce bursts of writes and fetch again if a write arrives during an RPC.
    async function refresh() {
      if (lifetime.signal.aborted) return
      refreshPending = true
      if (loading) return

      loading = true
      while (refreshPending && !lifetime.signal.aborted) {
        refreshPending = false
        try {
          const { data, error } = await supabase.rpc('wall_snapshot').abortSignal(lifetime.signal)
          if (lifetime.signal.aborted) return
          if (error || !data) throw error ?? new Error('Missing wall snapshot')

          graph = reconcileWall(data as WallSnapshot, graph, performance.now())
          setWall({ graph, offline: false })
        } catch {
          if (!lifetime.signal.aborted) setWall({ graph, offline: true })
        }
      }
      loading = false
    }

    const channel = supabase
      .channel(`orbit-wall-${nextChannelId++}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stars' }, () => void refresh())
      .on('system', {}, (message) => {
        // The replication listener may become ready after the channel has joined.
        if (message.extension === 'postgres_changes' && message.status === 'ok') void refresh()
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void refresh()
      })

    void refresh()
    const timer = window.setInterval(refresh, REFRESH_INTERVAL_MS)
    return () => {
      lifetime.abort()
      window.clearInterval(timer)
      void supabase.removeChannel(channel)
    }
  }, [supabase])

  return wall
}
