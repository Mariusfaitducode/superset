import { createFileRoute } from "@tanstack/react-router";
import { FocusGraphView } from "./components/FocusGraphView";

export const Route = createFileRoute("/_authenticated/_dashboard/graph/")({
	component: FocusGraphView,
});
