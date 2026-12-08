import { create } from "zustand";
import { persist } from "zustand/middleware";

export type WorkspacesGroupBy = "conversation" | "status" | "label";

interface WorkspacesLabelViewState {
	/** Label names; a workspace must have every one. Empty = no filter. */
	labelFilters: string[];
	groupBy: WorkspacesGroupBy;
	toggleLabelFilter: (name: string) => void;
	clearLabelFilters: () => void;
	setGroupBy: (groupBy: WorkspacesGroupBy) => void;
}

/** The fork's label filter and board grouping for the workspaces page. */
export const useWorkspacesLabelViewStore = create<WorkspacesLabelViewState>()(
	persist(
		(set) => ({
			labelFilters: [],
			groupBy: "conversation",
			toggleLabelFilter: (name) =>
				set((state) => {
					const key = name.toLowerCase();
					return state.labelFilters.some((item) => item.toLowerCase() === key)
						? {
								labelFilters: state.labelFilters.filter(
									(item) => item.toLowerCase() !== key,
								),
							}
						: { labelFilters: [...state.labelFilters, name] };
				}),
			clearLabelFilters: () => set({ labelFilters: [] }),
			setGroupBy: (groupBy) => set({ groupBy }),
		}),
		{
			name: "workspaces-label-view-v1",
			version: 2,
			// The board opens by conversation once, then keeps the user's choice.
			migrate: (persisted, version) => {
				const state = persisted as Partial<WorkspacesLabelViewState>;
				return {
					labelFilters: state.labelFilters ?? [],
					groupBy:
						version < 2 ? "conversation" : (state.groupBy ?? "conversation"),
				};
			},
			partialize: ({ labelFilters, groupBy }) => ({ labelFilters, groupBy }),
		},
	),
);
