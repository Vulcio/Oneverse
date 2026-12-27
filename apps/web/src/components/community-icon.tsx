import { createLucideIcon } from "lucide-react";

/** Community: people together, three of them where a team is two. Lucide has none, so it's drawn as its icons are. */
export const CommunityIcon = createLucideIcon("community", [
  ["circle", { cx: "12", cy: "9", r: "3.5", key: "middle" }],
  ["path", { d: "M6 20.5a6 6 0 0 1 12 0", key: "middle-shoulders" }],
  ["path", { d: "M6.5 3.8a3 3 0 0 0-1.6 5.6", key: "left" }],
  ["path", { d: "M1.8 16.5a5.2 5.2 0 0 1 2.8-3.7", key: "left-shoulder" }],
  ["path", { d: "M17.5 3.8a3 3 0 0 1 1.6 5.6", key: "right" }],
  ["path", { d: "M22.2 16.5a5.2 5.2 0 0 0-2.8-3.7", key: "right-shoulder" }],
]);
