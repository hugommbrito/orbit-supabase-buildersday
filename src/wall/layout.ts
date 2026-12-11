import { forceCenter, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3-force-3d'

type Point = { x: number; y: number; z: number }
type Placeable = { id: string; orbit?: Point }
type Link = { sourceId: string; targetId: string; similarity: number }
type LayoutNode = SimulationNodeDatum & { id: string }
type LayoutLink = { source: string | LayoutNode; target: string | LayoutNode; similarity: number }

// wall_snapshot() only returns links at or above 0.48. Links scale from faint at
// that floor to full strength for near-identical projects.
const MIN_LINK_SIMILARITY = 0.48
const FULL_LINK_SIMILARITY = 0.8

// The most similar pairs settle about 3.5 times closer than the weakest links,
// and the star repulsion keeps unrelated constellations farther apart.
const STAR_REPULSION = -50
const FIRST_LAYOUT_TICKS = 300
const UPDATE_TICKS = 120
const ENTRY_SPREAD = 12

export function linkStrength(similarity: number) {
  return Math.max(0, Math.min(1, (similarity - MIN_LINK_SIMILARITY) / (FULL_LINK_SIMILARITY - MIN_LINK_SIMILARITY)))
}

function linkDistance(similarity: number) {
  return 80 - 70 * linkStrength(similarity)
}

// Strong links hold their length; weak ones give way to the rest of the layout.
function linkPull(similarity: number) {
  return 0.25 + 0.75 * linkStrength(similarity)
}

// New stars start beside the stars they link to, so they settle into their
// constellation instead of crossing the map.
function entryPoint(id: string, links: Link[], placed: Map<string, Point>): Partial<Point> {
  const neighbors = links.flatMap(({ sourceId, targetId }) => {
    const other = sourceId === id ? targetId : targetId === id ? sourceId : undefined
    const point = other && placed.get(other)
    return point ? [point] : []
  })
  if (!neighbors.length) return {}

  const jitter = () => (Math.random() - 0.5) * ENTRY_SPREAD
  const mean = (axis: keyof Point) => neighbors.reduce((sum, point) => sum + point[axis], 0) / neighbors.length
  return { x: mean('x') + jitter(), y: mean('y') + jitter(), z: mean('z') + jitter() }
}

// Stars linked, directly or through others, to a star that just arrived. A
// newcomer can join two constellations, so both must be free to meet.
function affectedStars(stars: Placeable[], links: Link[]) {
  const neighbors = new Map(stars.map(({ id }) => [id, [] as string[]]))
  for (const { sourceId, targetId } of links) {
    neighbors.get(sourceId)?.push(targetId)
    neighbors.get(targetId)?.push(sourceId)
  }

  const affected = new Set(stars.flatMap((star) => (star.orbit ? [] : [star.id])))
  const pending = [...affected]
  while (pending.length) {
    for (const neighbor of neighbors.get(pending.pop()!) ?? []) {
      if (affected.has(neighbor)) continue
      affected.add(neighbor)
      pending.push(neighbor)
    }
  }
  return affected
}

// Gives every star without an orbit a place in three dimensions, so depth
// reflects similarity as much as the screen axes do. Only the constellations a
// newcomer joins resettle; every other star keeps its place.
export function placeStars(stars: Placeable[], links: Link[]) {
  if (stars.every((star) => star.orbit)) return

  const affected = affectedStars(stars, links)
  const placed = new Map(stars.flatMap((star) => (star.orbit ? [[star.id, star.orbit] as const] : [])))
  const nodes: LayoutNode[] = stars.map(({ id, orbit }) => {
    if (!orbit) return { id, ...entryPoint(id, links, placed) }
    return affected.has(id) ? { id, ...orbit } : { id, ...orbit, fx: orbit.x, fy: orbit.y, fz: orbit.z }
  })

  const simulation = forceSimulation(nodes, 3)
    .force('link', forceLink<LayoutNode, LayoutLink>(
      links.map(({ sourceId, targetId, similarity }) => ({ source: sourceId, target: targetId, similarity })),
    )
      .id((node) => node.id)
      .distance((link) => linkDistance(link.similarity))
      .strength((link) => linkPull(link.similarity)))
    .force('charge', forceManyBody<LayoutNode>().strength(STAR_REPULSION))
    .stop()
  // Centering would only shift the new stars once others are pinned.
  if (!placed.size) simulation.force('center', forceCenter<LayoutNode>())
  simulation.tick(placed.size ? UPDATE_TICKS : FIRST_LAYOUT_TICKS)

  for (const [index, star] of stars.entries()) {
    const { x = 0, y = 0, z = 0 } = nodes[index]
    if (!star.orbit || affected.has(star.id)) star.orbit = { x, y, z }
  }
}
