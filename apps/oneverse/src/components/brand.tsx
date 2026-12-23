import { AppTile } from "@oneverse/app/components/app-switcher";

/** Oneverse's logo and name, above the pages one sees signed out. */
export function OneverseBrand() {
  return (
    <>
      <AppTile app="oneverse" className="size-8" />
      Oneverse
    </>
  );
}
