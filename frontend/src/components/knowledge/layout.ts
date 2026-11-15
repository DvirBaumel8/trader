import dagre from '@dagrejs/dagre';

export const NODE_WIDTH = 160;
export const NODE_HEIGHT = 44;
const RANK_SEP = 90;
const NODE_SEP = 24;

type Pos = Record<string, { x: number; y: number }>;

/**
 * Left-to-right layout. Returns the top-left corner of every node.
 *
 * A tree (one root, every other node with exactly one parent) is laid out
 * here so siblings stack top to bottom in the order of their edges, which is
 * the order they were added. Anything else (extra links, several roots) goes
 * to dagre, which picks its own sibling order.
 */
export function layoutGraph(nodes: { id: string }[], edges: { from: string; to: string }[]): Pos {
  return treeLayout(nodes, edges) ?? dagreLayout(nodes, edges);
}

function treeLayout(nodes: { id: string }[], edges: { from: string; to: string }[]): Pos | null {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string, string[]>();
  const hasParent = new Set<string>();
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to) || hasParent.has(e.to)) return null;
    hasParent.add(e.to);
    children.set(e.from, [...(children.get(e.from) ?? []), e.to]);
  }
  const roots = nodes.filter((n) => !hasParent.has(n.id));
  if (roots.length !== 1) return null;

  const out: Pos = {};
  let nextLeafY = 0;
  // Returns the node's centre y; a parent sits midway between its first and last child.
  const place = (id: string, depth: number): number => {
    const kids = children.get(id) ?? [];
    let cy: number;
    if (kids.length === 0) {
      cy = nextLeafY + NODE_HEIGHT / 2;
      nextLeafY += NODE_HEIGHT + NODE_SEP;
    } else {
      const ys = kids.map((k) => place(k, depth + 1));
      cy = (ys[0] + ys[ys.length - 1]) / 2;
    }
    out[id] = { x: depth * (NODE_WIDTH + RANK_SEP), y: cy - NODE_HEIGHT / 2 };
    return cy;
  };
  place(roots[0].id, 0);
  // A cycle leaves nodes unreachable from the root.
  return Object.keys(out).length === nodes.length ? out : null;
}

function dagreLayout(nodes: { id: string }[], edges: { from: string; to: string }[]): Pos {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', ranksep: RANK_SEP, nodesep: NODE_SEP });
  g.setDefaultEdgeLabel(() => ({}));
  for (const n of nodes) g.setNode(n.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  for (const e of edges) g.setEdge(e.from, e.to);
  dagre.layout(g);
  const out: Pos = {};
  for (const n of nodes) {
    const p = g.node(n.id);
    out[n.id] = { x: p.x - NODE_WIDTH / 2, y: p.y - NODE_HEIGHT / 2 };
  }
  return out;
}

/**
 * Where an edge's label is right-aligned: just before the child. Edges into
 * the same node take their own line (alternating below/above, label height
 * is ~13px), so labels never coincide.
 */
export function edgeLabelAnchor(tx: number, ty: number, slot: number): { x: number; y: number } {
  const dy = (slot % 2 ? 1 : -1) * 16 * Math.ceil(slot / 2);
  return { x: tx - 6, y: ty + dy };
}
