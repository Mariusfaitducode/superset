import { useCallback, useEffect, useMemo, useRef } from "react";
import { WORK_STATE_COLOR_VAR } from "renderer/lib/agent-state";
import { PROJECT_STATUS_COLOR } from "renderer/routes/_authenticated/_dashboard/office/hooks/useProjectStatusLabels";
import { isProjectStatus } from "renderer/routes/_authenticated/_dashboard/pull-requests/utils/pullRequestProjects";
import type {
	FocusGraph,
	GraphNode,
	GraphNodeKind,
} from "../../utils/buildFocusGraph";
import { ForceLayout, type LayoutNode } from "../../utils/forceLayout";

/** Rest length of an edge, by the kind of node it leads to. */
const EDGE_LENGTH: Record<GraphNodeKind, number> = {
	subject: 160,
	workspace: 110,
	conversation: 42,
	pullRequest: 55,
	ticket: 60,
};

const MIN_SCALE = 0.15;
const MAX_SCALE = 4;
/** Below this zoom, only subjects and hovered nodes keep their names. */
const LABEL_SCALE = 0.9;

function radiusOf(node: GraphNode): number {
	switch (node.kind) {
		case "subject":
			return 13 + node.urgency * 9;
		case "workspace":
			return 7 + node.urgency * 4;
		case "conversation":
			return 4.5 + node.urgency * 4;
		case "pullRequest":
			return 5;
		case "ticket":
			return 4.5;
	}
}

interface Camera {
	x: number;
	y: number;
	scale: number;
}

interface Palette {
	background: string;
	foreground: string;
	muted: string;
	border: string;
	focus: string;
	state: Record<string, string>;
	late: string;
	soon: string;
}

/** CSS variables resolved once per theme: a canvas cannot read `var()`. */
function readPalette(element: HTMLElement): Palette {
	const style = getComputedStyle(element);
	const read = (name: string, fallback: string) =>
		style.getPropertyValue(name).trim() || fallback;
	const state: Record<string, string> = {};
	for (const [workState, variable] of Object.entries(WORK_STATE_COLOR_VAR)) {
		const name = variable.slice(4, -1);
		state[workState] = read(name, "#888");
	}
	return {
		background: read("--background", "#151110"),
		foreground: read("--foreground", "#eae8e6"),
		muted: read("--muted-foreground", "#a8a5a3"),
		border: read("--border", "#2a2827"),
		focus: read("--focus-mark", "#6366f1"),
		state,
		late: read("--sb-state-failed", "#ef4444"),
		soon: read("--sb-state-needsYou", "#f59e0b"),
	};
}

function nodeColor(node: GraphNode, palette: Palette): string {
	switch (node.kind) {
		case "subject":
			return node.status && isProjectStatus(node.status)
				? PROJECT_STATUS_COLOR[node.status]
				: palette.muted;
		case "workspace":
			return palette.muted;
		case "conversation":
			return palette.state[node.state ?? "resume"] ?? palette.muted;
		case "pullRequest":
			return node.waitingOnViewer ? palette.soon : palette.muted;
		case "ticket":
			return palette.focus;
	}
}

export interface FocusGraphCanvasProps {
	graph: FocusGraph;
	selectedId: string | null;
	onSelect: (id: string | null) => void;
	onOpen: (node: GraphNode) => void;
	/** Changes to a new object to move the camera onto a node. */
	centerOn: { id: string } | null;
	/** "D-3", "today", "2d late", in the user's language. */
	deadlineLabel: (daysLeft: number) => string;
}

/**
 * The graph drawn on a canvas, Obsidian-style: drag the background to pan,
 * scroll to zoom, drag a node to move it. Hover lights up a node's
 * neighbours; a click selects, a double click opens.
 */
export function FocusGraphCanvas({
	graph,
	selectedId,
	onSelect,
	onOpen,
	centerOn,
	deadlineLabel,
}: FocusGraphCanvasProps) {
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const layout = useRef(new ForceLayout()).current;
	const camera = useRef<Camera>({ x: 0, y: 0, scale: 1 });
	const fitted = useRef(false);
	const hoverId = useRef<string | null>(null);
	const frame = useRef<number | null>(null);
	const palette = useRef<Palette | null>(null);
	const state = useRef({ graph, selectedId });
	state.current = { graph, selectedId };
	const callbacks = useRef({ onSelect, onOpen, deadlineLabel });
	callbacks.current = { onSelect, onOpen, deadlineLabel };

	const byId = useMemo(
		() => new Map(graph.nodes.map((node) => [node.id, node])),
		[graph],
	);
	const byIdRef = useRef(byId);
	byIdRef.current = byId;
	const neighbours = useMemo(() => {
		const map = new Map<string, Set<string>>();
		for (const edge of graph.edges) {
			if (!map.has(edge.source)) map.set(edge.source, new Set());
			if (!map.has(edge.target)) map.set(edge.target, new Set());
			map.get(edge.source)?.add(edge.target);
			map.get(edge.target)?.add(edge.source);
		}
		return map;
	}, [graph]);
	const neighboursRef = useRef(neighbours);
	neighboursRef.current = neighbours;

	const draw = useRef(() => {});
	draw.current = () => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const context = canvas.getContext("2d");
		if (!context) return;
		palette.current ??= readPalette(canvas);
		const colors = palette.current;
		const ratio = window.devicePixelRatio || 1;
		const width = canvas.clientWidth;
		const height = canvas.clientHeight;
		if (
			canvas.width !== Math.round(width * ratio) ||
			canvas.height !== Math.round(height * ratio)
		) {
			canvas.width = Math.round(width * ratio);
			canvas.height = Math.round(height * ratio);
		}
		const { x, y, scale } = camera.current;
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		context.clearRect(0, 0, width, height);
		context.setTransform(
			ratio * scale,
			0,
			0,
			ratio * scale,
			ratio * (width / 2 - x * scale),
			ratio * (height / 2 - y * scale),
		);

		const { graph: current, selectedId: selected } = state.current;
		const focusId = hoverId.current ?? selected;
		const lit = focusId
			? new Set([focusId, ...(neighboursRef.current.get(focusId) ?? [])])
			: null;

		context.lineWidth = 1 / scale;
		for (const edge of current.edges) {
			const a = layout.nodes.get(edge.source);
			const b = layout.nodes.get(edge.target);
			if (!a || !b) continue;
			const on = lit?.has(edge.source) && lit.has(edge.target);
			context.globalAlpha = lit ? (on ? 0.9 : 0.08) : 0.35;
			context.strokeStyle = on ? colors.foreground : colors.muted;
			context.beginPath();
			context.moveTo(a.x, a.y);
			context.lineTo(b.x, b.y);
			context.stroke();
		}

		const labels: { node: GraphNode; at: LayoutNode; strong: boolean }[] = [];
		for (const node of current.nodes) {
			const at = layout.nodes.get(node.id);
			if (!at) continue;
			const dim = lit !== null && !lit.has(node.id);
			context.globalAlpha = dim ? 0.15 : 1;
			const color = nodeColor(node, colors);
			const r = at.radius;
			context.fillStyle = color;
			context.beginPath();
			if (node.kind === "pullRequest") {
				context.roundRect(at.x - r, at.y - r, r * 2, r * 2, r * 0.4);
			} else if (node.kind === "ticket") {
				context.moveTo(at.x, at.y - r * 1.2);
				context.lineTo(at.x + r * 1.2, at.y);
				context.lineTo(at.x, at.y + r * 1.2);
				context.lineTo(at.x - r * 1.2, at.y);
				context.closePath();
			} else {
				context.arc(at.x, at.y, r, 0, Math.PI * 2);
			}
			if (node.kind === "workspace") {
				context.fillStyle = colors.background;
				context.fill();
				context.lineWidth = 2 / scale;
				context.strokeStyle = color;
				context.stroke();
			} else {
				context.fill();
			}
			// Waiting on the user: a halo in the state's colour.
			if (node.kind === "conversation" && node.state === "waiting") {
				context.globalAlpha = dim ? 0.1 : 0.35;
				context.beginPath();
				context.arc(at.x, at.y, r + 5, 0, Math.PI * 2);
				context.lineWidth = 3 / scale;
				context.strokeStyle = color;
				context.stroke();
				context.globalAlpha = dim ? 0.15 : 1;
			}
			// Written to today: a ring in the foreground colour.
			if (node.talkedToday) {
				context.beginPath();
				context.arc(at.x, at.y, r + 1.8, 0, Math.PI * 2);
				context.lineWidth = 1.4 / scale;
				context.strokeStyle = colors.foreground;
				context.stroke();
			}
			if (node.id === selected) {
				context.beginPath();
				context.arc(at.x, at.y, r + 4, 0, Math.PI * 2);
				context.lineWidth = 2 / scale;
				context.strokeStyle = colors.focus;
				context.stroke();
			}
			const hovered = lit?.has(node.id) ?? false;
			if (
				!dim &&
				(node.kind === "subject" || hovered || scale >= LABEL_SCALE)
			) {
				labels.push({ node, at, strong: node.kind === "subject" || hovered });
			}
		}

		context.textAlign = "center";
		context.textBaseline = "top";
		for (const { node, at, strong } of labels) {
			const size = (node.kind === "subject" ? 13 : 11) / Math.sqrt(scale);
			context.font = `${node.kind === "subject" ? 600 : 400} ${size}px ui-sans-serif, system-ui, sans-serif`;
			const text =
				node.label.length > 42 ? `${node.label.slice(0, 40)}…` : node.label;
			context.globalAlpha = strong ? 1 : 0.7;
			context.fillStyle = strong ? colors.foreground : colors.muted;
			context.fillText(text, at.x, at.y + at.radius + 4);
			if (
				node.kind === "subject" &&
				node.daysLeft != null &&
				node.daysLeft <= 21
			) {
				context.font = `600 ${size * 0.85}px ui-sans-serif, system-ui, sans-serif`;
				context.fillStyle = node.daysLeft <= 2 ? colors.late : colors.soon;
				context.fillText(
					callbacks.current.deadlineLabel(node.daysLeft),
					at.x,
					at.y + at.radius + 6 + size,
				);
			}
		}
		context.globalAlpha = 1;
	};

	const schedule = useRef(() => {});
	schedule.current = () => {
		if (frame.current !== null) return;
		frame.current = requestAnimationFrame(() => {
			frame.current = null;
			const moving = layout.tick();
			draw.current();
			if (moving) schedule.current();
		});
	};

	const fit = useCallback(() => {
		const canvas = canvasRef.current;
		if (!canvas || layout.nodes.size === 0) return;
		let minX = Number.POSITIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (const node of layout.nodes.values()) {
			minX = Math.min(minX, node.x - node.radius);
			minY = Math.min(minY, node.y - node.radius);
			maxX = Math.max(maxX, node.x + node.radius);
			maxY = Math.max(maxY, node.y + node.radius);
		}
		const scale = Math.min(
			MAX_SCALE,
			Math.max(
				MIN_SCALE,
				Math.min(
					canvas.clientWidth / (maxX - minX + 120),
					canvas.clientHeight / (maxY - minY + 120),
				),
			),
		);
		camera.current = { x: (minX + maxX) / 2, y: (minY + maxY) / 2, scale };
	}, [layout]);

	useEffect(() => {
		layout.setGraph(
			graph.nodes.map((node) => ({ id: node.id, radius: radiusOf(node) })),
			graph.edges.map((edge) => {
				const target = byIdRef.current.get(edge.target);
				const source = byIdRef.current.get(edge.source);
				const length =
					source?.kind === "subject" && target?.kind === "ticket"
						? 70
						: EDGE_LENGTH[target?.kind ?? "workspace"];
				return { source: edge.source, target: edge.target, length };
			}),
		);
		if (!fitted.current && graph.nodes.length > 0) {
			// First data: lay out off-screen, then show the whole map at once.
			layout.settle();
			fit();
			fitted.current = true;
		}
		schedule.current();
	}, [graph, layout, fit]);

	useEffect(() => {
		if (!centerOn) return;
		const node = layout.nodes.get(centerOn.id);
		if (!node) return;
		camera.current = {
			x: node.x,
			y: node.y,
			scale: Math.max(camera.current.scale, 1.2),
		};
		schedule.current();
	}, [centerOn, layout]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: redraw on selection
	useEffect(() => {
		schedule.current();
	}, [selectedId]);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const resize = new ResizeObserver(() => schedule.current());
		resize.observe(canvas);
		const theme = new MutationObserver(() => {
			palette.current = null;
			schedule.current();
		});
		theme.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ["class", "style", "data-theme"],
		});

		const toWorld = (event: { clientX: number; clientY: number }) => {
			const rect = canvas.getBoundingClientRect();
			const { x, y, scale } = camera.current;
			return {
				x: (event.clientX - rect.left - rect.width / 2) / scale + x,
				y: (event.clientY - rect.top - rect.height / 2) / scale + y,
			};
		};

		let drag: {
			node: LayoutNode | null;
			startX: number;
			startY: number;
			camera: Camera;
			moved: boolean;
		} | null = null;

		const onPointerDown = (event: PointerEvent) => {
			if (event.button !== 0) return;
			canvas.setPointerCapture(event.pointerId);
			const at = toWorld(event);
			const node = layout.nodeAt(at.x, at.y, 4 / camera.current.scale);
			if (node) node.fixed = true;
			drag = {
				node,
				startX: event.clientX,
				startY: event.clientY,
				camera: { ...camera.current },
				moved: false,
			};
		};
		const onPointerMove = (event: PointerEvent) => {
			if (drag) {
				const dx = event.clientX - drag.startX;
				const dy = event.clientY - drag.startY;
				if (Math.hypot(dx, dy) > 3) drag.moved = true;
				if (!drag.moved) return;
				if (drag.node) {
					const at = toWorld(event);
					drag.node.x = at.x;
					drag.node.y = at.y;
					layout.reheat(0.3);
				} else {
					camera.current = {
						...drag.camera,
						x: drag.camera.x - dx / drag.camera.scale,
						y: drag.camera.y - dy / drag.camera.scale,
					};
				}
				schedule.current();
				return;
			}
			const at = toWorld(event);
			const node = layout.nodeAt(at.x, at.y, 4 / camera.current.scale);
			const next = node?.id ?? null;
			canvas.style.cursor = next ? "pointer" : "grab";
			if (next !== hoverId.current) {
				hoverId.current = next;
				schedule.current();
			}
		};
		const onPointerUp = (event: PointerEvent) => {
			if (!drag) return;
			const { node, moved } = drag;
			drag = null;
			canvas.releasePointerCapture(event.pointerId);
			if (node) node.fixed = false;
			if (!moved) callbacks.current.onSelect(node?.id ?? null);
		};
		const onDoubleClick = (event: MouseEvent) => {
			const at = toWorld(event);
			const node = layout.nodeAt(at.x, at.y, 4 / camera.current.scale);
			const target = node ? byIdRef.current.get(node.id) : null;
			if (target) callbacks.current.onOpen(target);
		};
		const onWheel = (event: WheelEvent) => {
			event.preventDefault();
			const before = toWorld(event);
			const factor = Math.exp(-event.deltaY * 0.0015);
			const scale = Math.min(
				MAX_SCALE,
				Math.max(MIN_SCALE, camera.current.scale * factor),
			);
			camera.current.scale = scale;
			// Keep the point under the cursor in place.
			const after = toWorld(event);
			camera.current.x += before.x - after.x;
			camera.current.y += before.y - after.y;
			schedule.current();
		};
		const onLeave = () => {
			if (hoverId.current !== null && !drag) {
				hoverId.current = null;
				schedule.current();
			}
		};

		canvas.addEventListener("pointerdown", onPointerDown);
		canvas.addEventListener("pointermove", onPointerMove);
		canvas.addEventListener("pointerup", onPointerUp);
		canvas.addEventListener("pointerleave", onLeave);
		canvas.addEventListener("dblclick", onDoubleClick);
		canvas.addEventListener("wheel", onWheel, { passive: false });
		return () => {
			resize.disconnect();
			theme.disconnect();
			canvas.removeEventListener("pointerdown", onPointerDown);
			canvas.removeEventListener("pointermove", onPointerMove);
			canvas.removeEventListener("pointerup", onPointerUp);
			canvas.removeEventListener("pointerleave", onLeave);
			canvas.removeEventListener("dblclick", onDoubleClick);
			canvas.removeEventListener("wheel", onWheel);
			if (frame.current !== null) cancelAnimationFrame(frame.current);
			frame.current = null;
		};
	}, [layout]);

	return (
		<canvas
			ref={canvasRef}
			className="absolute inset-0 h-full w-full cursor-grab touch-none"
		/>
	);
}
