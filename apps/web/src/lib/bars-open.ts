import { useRouteContext } from "@tanstack/react-router";

/**
 * Whether bars and beats are open to this person (Admin > Features,
 * `gridView`): the bars row, the Grid view, and the Editor's Bars mode, bar
 * lines and beats. For admins while they're reworked; for anyone else
 * nothing says they exist, and what a song has of them is kept.
 */
export function useBarsOpen(): boolean {
  const { session } = useRouteContext({ from: "/_protected" });
  return !!session.features?.includes("gridView");
}
