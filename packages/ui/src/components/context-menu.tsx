import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";

/**
 * The menu a right click (a long press on a touch screen, the menu key)
 * opens where it was pressed, in place of the browser's. Its items are the
 * dropdown menu's (`DropdownMenuContent`, `DropdownMenuItem`…), so a thing's
 * right-click menu and its "…" button's say the same.
 */
function ContextMenu(props: ContextMenuPrimitive.Root.Props) {
  return <ContextMenuPrimitive.Root data-slot="context-menu" {...props} />;
}

function ContextMenuTrigger(props: ContextMenuPrimitive.Trigger.Props) {
  return <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />;
}

export { ContextMenu, ContextMenuTrigger };
