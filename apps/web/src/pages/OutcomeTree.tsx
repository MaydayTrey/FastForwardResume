import type { KeyboardEvent } from 'react';
import type { OutcomeNode } from '@ffr/contract';
import { OUTCOME_LABELS } from './trackerLabels.ts';

/**
 * The outcome tree (spec 4.7, RR-29): all applications at the left, branching
 * through each stage to each outcome. Bar height and branch width are
 * proportional to the number of applications. Every node carries its count
 * and name as text, so colour is never the only cue.
 */

const WIDTH = 900;
const BAR = 12;
const LABEL_SPACE = 160;
const GAP = 18;
const LABEL_ABOVE = 22;
const MIN_LEAF = 20;

interface Placed {
  node: OutcomeNode;
  depth: number;
  x: number;
  y: number;
  height: number;
  children: Placed[];
}

function layout(root: OutcomeNode) {
  const depthOf = (n: OutcomeNode): number => (n.children.length === 0 ? 0 : 1 + Math.max(...n.children.map(depthOf)));
  const maxDepth = Math.max(1, depthOf(root));
  const step = Math.min(230, (WIDTH - BAR - LABEL_SPACE) / maxDepth);
  // One application is `unit` pixels tall everywhere, so heights compare across the whole tree.
  const unit = Math.max(2, Math.min(26, 300 / Math.max(1, root.count)));
  const barHeight = (n: OutcomeNode) => Math.max(3, n.count * unit);

  const space = new Map<string, number>();
  const measure = (n: OutcomeNode): number => {
    const own = n.children.length === 0 ? Math.max(barHeight(n), MIN_LEAF) : barHeight(n) + LABEL_ABOVE;
    const below = n.children.reduce((sum, c) => sum + measure(c), 0) + GAP * Math.max(0, n.children.length - 1);
    const total = Math.max(own, below);
    space.set(n.id, total);
    return total;
  };
  const height = measure(root);

  const place = (n: OutcomeNode, depth: number, top: number): Placed => {
    const total = space.get(n.id)!;
    const h = barHeight(n);
    const inner = n.children.reduce((sum, c) => sum + space.get(c.id)!, 0) + GAP * Math.max(0, n.children.length - 1);
    let cursor = top + (total - inner) / 2;
    const children = n.children.map((c) => {
      const placed = place(c, depth + 1, cursor);
      cursor += space.get(c.id)! + GAP;
      return placed;
    });
    const labelRoom = n.children.length === 0 ? 0 : LABEL_ABOVE;
    return { node: n, depth, x: depth * step, y: top + labelRoom + (total - labelRoom - h) / 2, height: h, children };
  };
  return { tree: place(root, 0, 0), height };
}

/** A band from a slice of the parent's bar to the whole of the child's bar. */
function band(parent: Placed, from: number, thickness: number, child: Placed): string {
  const x0 = parent.x + BAR;
  const x1 = child.x;
  const mid = (x0 + x1) / 2;
  const y0 = parent.y + from;
  return [
    `M${x0},${y0}`,
    `C${mid},${y0} ${mid},${child.y} ${x1},${child.y}`,
    `L${x1},${child.y + child.height}`,
    `C${mid},${child.y + child.height} ${mid},${y0 + thickness} ${x0},${y0 + thickness}`,
    'Z',
  ].join(' ');
}

const pathLabel = (id: string) => id.split('/').map((k) => OUTCOME_LABELS[k as keyof typeof OUTCOME_LABELS]).join(' → ');

export function OutcomeTree(props: { root: OutcomeNode; selected: string; onSelect: (node: OutcomeNode) => void }) {
  const { root, selected, onSelect } = props;
  const { tree, height } = layout(root);
  const pad = 14;

  const draw = (p: Placed): React.ReactNode => {
    let offset = 0;
    const isLeaf = p.children.length === 0;
    const share = root.count > 0 ? Math.round((p.node.count / root.count) * 100) : 0;
    const press = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(p.node);
      }
    };
    return (
      <g key={p.node.id}>
        {p.children.map((child) => {
          const thickness = (p.height * child.node.count) / Math.max(1, p.node.count);
          const d = band(p, offset, thickness, child);
          offset += thickness;
          return <path key={child.node.id} d={d} className={`flow flow-${child.node.kind}${selected === child.node.id ? ' on' : ''}`} />;
        })}
        <g
          className={`node node-${p.node.kind}${selected === p.node.id ? ' on' : ''}`}
          role="button"
          tabIndex={0}
          aria-pressed={selected === p.node.id}
          aria-label={`${p.node.count} ${OUTCOME_LABELS[p.node.kind]}, ${share}% of applications shown. Path: ${pathLabel(p.node.id)}. Show these applications.`}
          onClick={() => onSelect(p.node)}
          onKeyDown={press}
        >
          <title>{`${pathLabel(p.node.id)}: ${p.node.count} (${share}% of those shown)`}</title>
          {/* A generous invisible target, since a small count makes a thin bar. */}
          <rect className="hit" x={p.x - 6} y={p.y - (isLeaf ? 6 : LABEL_ABOVE)} width={isLeaf ? LABEL_SPACE : 120} height={p.height + (isLeaf ? 12 : LABEL_ABOVE + 6)} />
          <rect className="bar" x={p.x} y={p.y} width={BAR} height={p.height} rx={2} />
          <text x={isLeaf ? p.x + BAR + 8 : p.x} y={isLeaf ? p.y + p.height / 2 : p.y - 7} dominantBaseline={isLeaf ? 'central' : 'auto'}>
            <tspan className="n">{p.node.count}</tspan> {OUTCOME_LABELS[p.node.kind]}
          </text>
        </g>
        {p.children.map(draw)}
      </g>
    );
  };

  return (
    <div className="tree-scroll">
      <svg className="tree" viewBox={`${-pad} ${-pad} ${WIDTH + pad * 2} ${height + pad * 2}`} role="group" aria-label="Outcome tree. Each node is a button that lists its applications.">
        {draw(tree)}
      </svg>
    </div>
  );
}
