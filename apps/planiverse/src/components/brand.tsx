import { AppTile } from "@oneverse/app/components/app-switcher";

/** Plan's logo and name, above the pages one sees signed out. */
export function PlaniverseBrand() {
  return (
    <>
      <AppTile app="plan" className="size-8" />
      Oneverse Plan
    </>
  );
}
