import type { GraphData, NodeObject } from 'react-force-graph-2d'

type Builder = {
  id: string
  name: string
  building: string
}

type SnapshotLink = {
  source: string
  target: string
  similarity: number
}

export type WallSnapshot = {
  nodes: Builder[]
  links: SnapshotLink[]
}

export type Star = {
  id: string
  depth: number
  orbit?: { x: number; y: number; z: number }
  viewDepth?: number
  enteredAt?: number
}

export type Connection = {
  sourceId: string
  targetId: string
  similarity: number
  enteredAt?: number
}

export type WallGraph = {
  data: GraphData<Star, Connection>
  builders: Map<string, Builder>
  constellations: number
  animateUntil: number
}

export const EMPTY_GRAPH: GraphData<Star, Connection> = { nodes: [], links: [] }
export const STAR_PULSE_MS = 1450
export const LINK_FADE_MS = 850

// wall_snapshot() only returns links at or above 0.48. Links scale from faint at
// that floor to full strength for near-identical projects.
const MIN_LINK_SIMILARITY = 0.48
const FULL_LINK_SIMILARITY = 0.8

export function linkStrength(similarity: number) {
  return Math.max(0, Math.min(1, (similarity - MIN_LINK_SIMILARITY) / (FULL_LINK_SIMILARITY - MIN_LINK_SIMILARITY)))
}

// The most similar pairs settle about 3.5 times closer than the weakest links,
// and the stronger star repulsion keeps unrelated constellations farther apart.
// The force layout's defaults are a distance of 30 and a repulsion of -30.
export const STAR_REPULSION = -50

export function linkDistance(similarity: number) {
  return 80 - 70 * linkStrength(similarity)
}

// Strong links hold their length; weak ones give way to the rest of the layout.
export function linkPull(similarity: number) {
  return 0.25 + 0.75 * linkStrength(similarity)
}

// A visual depth independent of project similarity and snapshot ordering.
function starDepth(id: string) {
  let hash = 2166136261
  for (const character of id) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 0) / 0xffffffff
}

function connectionKey(source: string, target: string) {
  return source < target ? `${source}:${target}` : `${target}:${source}`
}

function countConstellations(nodes: Star[], links: Connection[]) {
  const neighbors = new Map(nodes.map(({ id }) => [id, [] as string[]]))
  for (const { sourceId, targetId } of links) {
    neighbors.get(sourceId)?.push(targetId)
    neighbors.get(targetId)?.push(sourceId)
  }

  const seen = new Set<string>()
  let count = 0
  for (const [id, adjacent] of neighbors) {
    if (!adjacent.length || seen.has(id)) continue

    count++
    seen.add(id)
    const pending = [id]
    while (pending.length) {
      for (const neighbor of neighbors.get(pending.pop()!) ?? []) {
        if (seen.has(neighbor)) continue
        seen.add(neighbor)
        pending.push(neighbor)
      }
    }
  }

  return count
}

export function reconcileWall(snapshot: WallSnapshot, previous: WallGraph | null, now: number): WallGraph {
  const before = previous?.data ?? EMPTY_GRAPH
  const oldNodes = new Map(before.nodes.map((node) => [node.id, node]))
  const oldLinks = new Map(before.links.map((link) => [connectionKey(link.sourceId, link.targetId), link]))
  const builders = new Map(snapshot.nodes.map((builder) => [builder.id, builder]))
  const enteredAt = previous ? now : undefined
  const nodes: NodeObject<Star>[] = []
  const links: WallGraph['data']['links'] = []
  let animateUntil = previous?.animateUntil ?? 0
  let graphChanged = false

  for (const { id } of builders.values()) {
    const existing = oldNodes.get(id)
    if (!existing) {
      graphChanged = true
      if (enteredAt !== undefined) animateUntil = now + STAR_PULSE_MS
    }
    nodes.push(existing ?? { id, depth: starDepth(id), enteredAt })
  }

  for (const { source, target, similarity } of snapshot.links) {
    if (source === target || !builders.has(source) || !builders.has(target)) continue

    const existing = oldLinks.get(connectionKey(source, target))
    if (existing?.similarity === similarity) {
      links.push(existing)
    } else {
      graphChanged = true
      if (!existing && enteredAt !== undefined) {
        animateUntil = Math.max(animateUntil, now + LINK_FADE_MS)
      }
      links.push({ sourceId: source, targetId: target, similarity, enteredAt: existing ? existing.enteredAt : enteredAt })
    }
  }

  // Keep the canvas data stable for edits that only change a builder's text.
  if (!graphChanged && nodes.length === before.nodes.length && links.length === before.links.length) {
    return { data: before, builders, constellations: previous?.constellations ?? 0, animateUntil }
  }

  return { data: { nodes, links }, builders, constellations: countConstellations(nodes, links), animateUntil }
}
