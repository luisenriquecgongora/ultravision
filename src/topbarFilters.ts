/** Number of top bar filters that hide tickets, shown on the Filters button so a filter inside the menu is never forgotten. */
export function activeFilterCount(...values: string[]): number {
  return values.filter(v => v !== "all").length;
}
