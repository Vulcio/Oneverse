import { useEffect, useRef, useState, type ComponentProps, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { ContextMenu, ContextMenuTrigger } from "./context-menu";
import { DropdownMenuContent } from "./dropdown-menu";
import { cn } from "../lib/utils";

/** Where the menu was opened, for something its items open there in turn (a list to pick from). */
export interface MenuPlace {
  getBoundingClientRect: () => DOMRect;
}

/** What marks a row as having a menu: its key, given back to `items`. */
export const menuRow = (key: string) => ({ "data-menu-row": key });

/** Typed in: the browser's own menu there (paste, spelling). */
const FIELDS = "input, textarea, [contenteditable]:not([contenteditable=false])";

/**
 * The right-click menu of a list's rows (issue #868): one for the whole
 * list, whatever its length, opened on the row pressed - a right click, a
 * long press on a touch screen, the menu key. A row says it has one with
 * `menuRow(key)`; `items` gives its items (`DropdownMenuItem`…), null for
 * none. Fields, and what's between the rows, keep the browser's menu.
 *
 * The row is outlined just inside its edges; one that's a picture sets
 * `--menu-row-outline` to have it around.
 *
 * It adds no box of its own to the page. What an item opens (a dialog) goes
 * outside of it: the items are gone once the menu closes.
 */
export function RowMenu({ items, touch = true, testId, children }: {
  items: (key: string, at: MenuPlace) => ReactNode;
  /** Off where a long press does something else already. */
  touch?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<{ key: string; at: MenuPlace; row: Element } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // The row it's about, outlined while it's open.
  const row = open ? on?.row : undefined;
  useEffect(() => {
    row?.setAttribute("data-menu-open", "");
    return () => row?.removeAttribute("data-menu-open");
  }, [row]);

  /** The row pressed becomes the menu's; false where there's none. */
  const press = (target: EventTarget, x: number, y: number): boolean => {
    if (!(target instanceof Element) || !root.current?.contains(target) || target.closest(FIELDS)) return false;
    const pressed = target.closest("[data-menu-row]");
    const key = pressed?.getAttribute("data-menu-row");
    if (!pressed || !key || !root.current.contains(pressed)) return false;
    const at = { getBoundingClientRect: () => new DOMRect(x, y, 0, 0) };
    if (!items(key, at)) return false;
    setOn({ key, at, row: pressed });
    return true;
  };
  type Handled<E> = E & { preventBaseUIHandler: () => void };
  const onContextMenu = (event: Handled<MouseEvent>) => {
    if (press(event.target, event.clientX, event.clientY)) return;
    event.preventBaseUIHandler();
    // Base UI keeps the browser's menu from the whole list, with a listener of its own on the document.
    event.nativeEvent.stopImmediatePropagation();
  };
  const onTouchStart = (event: Handled<TouchEvent>) => {
    const finger = event.touches[0];
    // Held, these are on their way to something else: a handle being dragged, a list being picked from.
    const held = event.target instanceof Element && event.target.closest("button, select");
    if (touch && !held && finger && press(event.target, finger.clientX, finger.clientY)) return;
    event.preventBaseUIHandler();
  };
  return (
    <ContextMenu open={open} onOpenChange={setOpen}>
      <ContextMenuTrigger
        ref={root}
        className={cn("contents", touch && "max-md:select-none", "[&_[data-menu-open]]:rounded-sm [&_[data-menu-open]]:outline-2 [&_[data-menu-open]]:outline-offset-(--menu-row-outline,-2px) [&_[data-menu-open]]:outline-ring")}
        onContextMenu={onContextMenu as ComponentProps<typeof ContextMenuTrigger>["onContextMenu"]}
        onTouchStart={onTouchStart as ComponentProps<typeof ContextMenuTrigger>["onTouchStart"]}
      >
        {children}
      </ContextMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48 [&_svg]:size-4" data-testid={testId}>
        {on ? items(on.key, on.at) : null}
      </DropdownMenuContent>
    </ContextMenu>
  );
}
