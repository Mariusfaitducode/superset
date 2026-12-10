export interface LayoutNode {
	id: string;
	x: number;
	y: number;
	vx: number;
	vy: number;
	radius: number;
	/** Held by the user's drag: forces do not move it. */
	fixed: boolean;
}

export interface LayoutEdge {
	source: string;
	target: string;
	/** Rest length in world units. */
	length: number;
}

const REPULSION = 20000;
const SPRING = 0.04;
const GRAVITY = 0.012;
const DAMPING = 0.82;
const MAX_SPEED = 40;
/** Pairs further apart than this do not push each other. */
const REPULSION_RANGE = 900;

/**
 * A small force-directed layout: nodes push each other away, edges pull like
 * springs, and a weak gravity keeps the graph centred. Positions survive a
 * data refresh, so the map does not jump when an agent changes state.
 */
export class ForceLayout {
	readonly nodes = new Map<string, LayoutNode>();
	private edges: LayoutEdge[] = [];
	/** Cools down to 0; a change of data or a drag warms it again. */
	alpha = 1;

	setGraph(
		nodes: readonly { id: string; radius: number }[],
		edges: readonly LayoutEdge[],
	): void {
		const next = new Map<string, LayoutNode>();
		const neighbours = new Map<string, string[]>();
		for (const edge of edges) {
			neighbours.set(edge.target, [
				...(neighbours.get(edge.target) ?? []),
				edge.source,
			]);
			neighbours.set(edge.source, [
				...(neighbours.get(edge.source) ?? []),
				edge.target,
			]);
		}
		let added = 0;
		for (const { id, radius } of nodes) {
			const known = this.nodes.get(id);
			if (known) {
				known.radius = radius;
				next.set(id, known);
				continue;
			}
			added += 1;
			// A new node starts next to a neighbour already placed.
			const anchor = (neighbours.get(id) ?? [])
				.map((other) => this.nodes.get(other) ?? next.get(other))
				.find((node) => node !== undefined);
			const angle = hashAngle(id);
			const distance = anchor ? 60 : 300 + (added % 7) * 40;
			next.set(id, {
				id,
				x: (anchor?.x ?? 0) + Math.cos(angle) * distance,
				y: (anchor?.y ?? 0) + Math.sin(angle) * distance,
				vx: 0,
				vy: 0,
				radius,
				fixed: false,
			});
		}
		const changed = added > 0 || next.size !== this.nodes.size;
		this.nodes.clear();
		for (const [id, node] of next) this.nodes.set(id, node);
		this.edges = edges.filter(
			(edge) => this.nodes.has(edge.source) && this.nodes.has(edge.target),
		);
		if (changed) this.alpha = Math.max(this.alpha, added > 5 ? 1 : 0.5);
	}

	reheat(alpha = 0.4): void {
		this.alpha = Math.max(this.alpha, alpha);
	}

	/** One step of the simulation. Returns false once it has settled. */
	tick(): boolean {
		if (this.alpha < 0.005) return false;
		const list = [...this.nodes.values()];
		const alpha = this.alpha;

		for (let i = 0; i < list.length; i += 1) {
			const a = list[i] as LayoutNode;
			for (let j = i + 1; j < list.length; j += 1) {
				const b = list[j] as LayoutNode;
				let dx = b.x - a.x;
				let dy = b.y - a.y;
				let distance2 = dx * dx + dy * dy;
				if (distance2 > REPULSION_RANGE * REPULSION_RANGE) continue;
				if (distance2 < 1) {
					dx = Math.random() - 0.5;
					dy = Math.random() - 0.5;
					distance2 = 1;
				}
				const distance = Math.sqrt(distance2);
				const minimum = a.radius + b.radius + 8;
				let force = (REPULSION * alpha) / (distance2 * distance);
				if (distance < minimum)
					force += ((minimum - distance) / distance) * 0.5;
				const fx = dx * force;
				const fy = dy * force;
				a.vx -= fx;
				a.vy -= fy;
				b.vx += fx;
				b.vy += fy;
			}
		}

		for (const edge of this.edges) {
			const a = this.nodes.get(edge.source) as LayoutNode;
			const b = this.nodes.get(edge.target) as LayoutNode;
			const dx = b.x - a.x;
			const dy = b.y - a.y;
			const distance = Math.sqrt(dx * dx + dy * dy) || 1;
			const force = ((distance - edge.length) / distance) * SPRING * alpha;
			a.vx += dx * force;
			a.vy += dy * force;
			b.vx -= dx * force;
			b.vy -= dy * force;
		}

		for (const node of list) {
			if (node.fixed) {
				node.vx = 0;
				node.vy = 0;
				continue;
			}
			node.vx = (node.vx - node.x * GRAVITY * alpha) * DAMPING;
			node.vy = (node.vy - node.y * GRAVITY * alpha) * DAMPING;
			const speed = Math.hypot(node.vx, node.vy);
			if (speed > MAX_SPEED) {
				node.vx = (node.vx / speed) * MAX_SPEED;
				node.vy = (node.vy / speed) * MAX_SPEED;
			}
			node.x += node.vx;
			node.y += node.vy;
		}
		this.alpha *= 0.985;
		return true;
	}

	/** Runs the layout to rest without drawing, for the first frame. */
	settle(maxTicks = 400): void {
		for (let i = 0; i < maxTicks && this.tick(); i += 1) {}
	}

	nodeAt(x: number, y: number, slack = 4): LayoutNode | null {
		let best: LayoutNode | null = null;
		let bestDistance = Number.POSITIVE_INFINITY;
		for (const node of this.nodes.values()) {
			const distance = Math.hypot(node.x - x, node.y - y);
			if (distance <= node.radius + slack && distance < bestDistance) {
				best = node;
				bestDistance = distance;
			}
		}
		return best;
	}
}

/** A stable angle per id, so a reload lays the graph out the same way. */
function hashAngle(id: string): number {
	let hash = 0;
	for (let i = 0; i < id.length; i += 1) {
		hash = (hash * 31 + id.charCodeAt(i)) | 0;
	}
	return ((hash >>> 0) % 360) * (Math.PI / 180);
}
