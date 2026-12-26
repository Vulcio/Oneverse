import { ThemeSwitch } from "@oneverse/app/components/theme-switch";
import { setThemeChoice, useMode, type ThemeChoice } from "#/lib/mode";

/** The apps' light or dark switch, on Songverse's own choice (lib/mode.ts), which its modes read. */
export function SongverseThemeSwitch({ onChange }: { onChange?: (choice: ThemeChoice) => void }) {
  const { choice } = useMode();
  return <ThemeSwitch own={{ choice, set: setThemeChoice }} onChange={onChange} />;
}
