import { expect, test } from "bun:test";
import { ForceLayout } from "./forceLayout";

test("settles linked nodes near their rest length and apart from others", () => {
	const layout = new ForceLayout();
	layout.setGraph(
		[
			{ id: "hub", radius: 20 },
			{ id: "a", radius: 8 },
			{ id: "b", radius: 8 },
			{ id: "c", radius: 8 },
		],
		[
			{ source: "hub", target: "a", length: 80 },
			{ source: "hub", target: "b", length: 80 },
			{ source: "hub", target: "c", length: 80 },
		],
	);
	layout.settle(2000);
	expect(layout.tick()).toBe(false);
	const hub = layout.nodes.get("hub");
	for (const id of ["a", "b", "c"]) {
		const node = layout.nodes.get(id);
		if (!hub || !node) throw new Error("missing node");
		const distance = Math.hypot(node.x - hub.x, node.y - hub.y);
		expect(distance).toBeGreaterThan(40);
		expect(distance).toBeLessThan(250);
	}
});

test("keeps known positions when the data refreshes", () => {
	const layout = new ForceLayout();
	layout.setGraph([{ id: "a", radius: 8 }], []);
	layout.settle();
	const before = { ...(layout.nodes.get("a") as { x: number; y: number }) };
	layout.setGraph(
		[
			{ id: "a", radius: 8 },
			{ id: "b", radius: 8 },
		],
		[{ source: "a", target: "b", length: 60 }],
	);
	const a = layout.nodes.get("a");
	const b = layout.nodes.get("b");
	expect(a?.x).toBe(before.x);
	expect(Math.hypot((b?.x ?? 0) - before.x, (b?.y ?? 0) - before.y)).toBe(60);
});

test("finds the node under a point", () => {
	const layout = new ForceLayout();
	layout.setGraph([{ id: "a", radius: 10 }], []);
	const a = layout.nodes.get("a");
	if (!a) throw new Error("missing node");
	expect(layout.nodeAt(a.x + 9, a.y)?.id).toBe("a");
	expect(layout.nodeAt(a.x + 40, a.y)).toBeNull();
});
