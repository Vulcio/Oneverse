import { useRender } from "@base-ui/react/use-render";
import { PanelLeftIcon } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
} from "react";
import { useIsMobile } from "../hooks/use-mobile";
import { createDeviceStore } from "../lib/device-store";
import { cn } from "../lib/utils";
import { Button } from "./button";
import { Separator } from "./separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "./tooltip";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
const SIDEBAR_WIDTH = "16rem";
const SIDEBAR_WIDTH_MOBILE = "18rem";
const SIDEBAR_WIDTH_ICON = "3rem";

/** A tablet held upright: room for a page, not for a page and a sidebar (issue #1000). `upright-tablet:` in theme.css is the same. */
const UPRIGHT_TABLET = "(min-width: 768px) and (max-width: 1100px) and (orientation: portrait)";

function useUprightTablet(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(UPRIGHT_TABLET);
      query.addEventListener("change", changed);
      return () => query.removeEventListener("change", changed);
    },
    () => window.matchMedia(UPRIGHT_TABLET).matches,
    () => false,
  );
}

/** The sidebar kept open beside the page on an upright tablet, chosen on this device. */
const sidebarPinned = createDeviceStore<boolean>("oneverse.sidebarPinned", { fallback: false, parse: (raw) => raw === "true", format: (pinned) => (pinned ? "true" : null) });

type SidebarContextValue = {
  state: "expanded" | "collapsed";
  open: boolean;
  setOpen: (open: boolean) => void;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  isMobile: boolean;
  toggleSidebar: () => void;
  /** On an upright tablet: it can be pinned, and unpinned it's over the page (`floating`), closed when the page opens. */
  canPin: boolean;
  pinned: boolean;
  setPinned: (pinned: boolean) => void;
  floating: boolean;
};

const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const context = useContext(SidebarContext);
  if (!context) throw new Error("useSidebar must be used within a SidebarProvider");
  return context;
}

function SidebarProvider({ className, style, children, ...props }: ComponentProps<"div">) {
  const isMobile = useIsMobile();
  const [openMobile, setOpenMobile] = useState(false);
  const [beside, setBeside] = useState(true);
  const [over, setOver] = useState(false);
  const canPin = useUprightTablet();
  const pinned = sidebarPinned.use();
  const floating = canPin && !pinned;
  const open = floating ? over : beside;

  useEffect(() => {
    const match = document.cookie.match(new RegExp(`(?:^|; )${SIDEBAR_COOKIE_NAME}=([^;]*)`));
    if (match?.[1]) setBeside(match[1] === "true");
  }, []);

  const keepBeside = useCallback((value: boolean) => {
    setBeside(value);
    document.cookie = `${SIDEBAR_COOKIE_NAME}=${value}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
  }, []);
  // Over the page, it's open for a moment: nothing to remember.
  const setOpen = floating ? setOver : keepBeside;
  const setPinned = useCallback(
    (value: boolean) => {
      sidebarPinned.set(value);
      if (value) keepBeside(true);
      // Unpinned, it stays until the page is touched.
      setOver(!value);
    },
    [keepBeside],
  );

  const toggleSidebar = useCallback(() => {
    return isMobile ? setOpenMobile((v) => !v) : setOpen(!open);
  }, [isMobile, open, setOpen]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "b" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        toggleSidebar();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleSidebar]);

  const state = open ? "expanded" : "collapsed";

  const value = useMemo<SidebarContextValue>(
    () => ({ state, open, setOpen, openMobile, setOpenMobile, isMobile, toggleSidebar, canPin, pinned, setPinned, floating }),
    [state, open, setOpen, openMobile, isMobile, toggleSidebar, canPin, pinned, setPinned, floating],
  );

  return (
    <SidebarContext.Provider value={value}>
      <div
        data-slot="sidebar-wrapper"
        style={
          {
            "--sidebar-width": SIDEBAR_WIDTH,
            "--sidebar-width-icon": SIDEBAR_WIDTH_ICON,
            ...style,
          } as CSSProperties
        }
        className={cn("flex min-h-screen w-full", className)}
        {...props}
      >
        {children}
      </div>
    </SidebarContext.Provider>
  );
}

function Sidebar({ className, children, ...props }: ComponentProps<"div">) {
  const { isMobile, state, openMobile, setOpenMobile } = useSidebar();

  if (isMobile) {
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          data-sidebar="sidebar"
          data-slot="sidebar"
          side="left"
          className={cn("w-(--sidebar-width) gap-0 bg-sidebar p-0 text-sidebar-foreground [&>button]:hidden", className)}
          style={{ "--sidebar-width": SIDEBAR_WIDTH_MOBILE, ...props.style } as CSSProperties}
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Sidebar</SheetTitle>
            <SheetDescription>Navigation</SheetDescription>
          </SheetHeader>
          {/* Following a link closes the sheet; a new-tab click or a
              non-link control (a section toggle, a menu) leaves it open.
              React events bubble through portals, so this also catches
              links in dropdown menus opened from the sidebar. */}
          <div
            className="flex h-full w-full flex-col"
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              if (event.target instanceof Element && event.target.closest("a[href]")) setOpenMobile(false);
            }}
          >
            {children}
          </div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <div
      data-slot="sidebar"
      data-state={state}
      className={cn(
        "group/sidebar relative hidden shrink-0 border-r bg-sidebar text-sidebar-foreground transition-[width] duration-200 ease-linear md:block",
        state === "expanded" ? "w-(--sidebar-width)" : "w-(--sidebar-width-icon)",
        className,
      )}
      {...props}
    >
      <div className="sticky top-0 flex h-screen w-full flex-col overflow-x-hidden">{children}</div>
      <SidebarRail />
    </div>
  );
}

/** The sidebar's edge: clicking it collapses or expands the sidebar, as in shadcn's. */
function SidebarRail({ className, ...props }: ComponentProps<"button">) {
  const { toggleSidebar, state } = useSidebar();
  return (
    <button
      type="button"
      data-slot="sidebar-rail"
      aria-label={state === "expanded" ? "Collapse sidebar" : "Expand sidebar"}
      tabIndex={-1}
      onClick={toggleSidebar}
      title={state === "expanded" ? "Collapse sidebar (Ctrl B)" : "Expand sidebar (Ctrl B)"}
      className={cn(
        "absolute inset-y-0 -right-2 z-20 w-4 transition-all ease-linear after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 hover:after:bg-sidebar-border",
        state === "expanded" ? "cursor-w-resize" : "cursor-e-resize",
        className,
      )}
      {...props}
    />
  );
}

function SidebarTrigger({ className, onClick, ...props }: ComponentProps<typeof Button>) {
  const { toggleSidebar } = useSidebar();
  return (
    <Button
      data-slot="sidebar-trigger"
      variant="ghost"
      size="icon"
      className={cn("size-7", className)}
      onClick={(event) => {
        onClick?.(event);
        toggleSidebar();
      }}
      {...props}
    >
      <PanelLeftIcon />
      <span className="sr-only">Toggle Sidebar</span>
    </Button>
  );
}

function SidebarInset({ className, ...props }: ComponentProps<"main">) {
  return <main data-slot="sidebar-inset" className={cn("flex min-h-screen min-w-0 flex-1 flex-col", className)} {...props} />;
}

function SidebarHeader({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="sidebar-header" className={cn("flex flex-col gap-2 p-2", className)} {...props} />;
}

function SidebarFooter({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="sidebar-footer" className={cn("flex flex-col gap-2 p-2", className)} {...props} />;
}

function SidebarSeparator({ className, ...props }: ComponentProps<typeof Separator>) {
  return <Separator data-slot="sidebar-separator" className={cn("mx-2 w-auto bg-sidebar-border", className)} {...props} />;
}

function SidebarContent({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="sidebar-content"
      className={cn("flex min-h-0 flex-1 flex-col gap-2 overflow-x-hidden overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}
      {...props}
    />
  );
}

function SidebarGroup({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="sidebar-group" className={cn("relative flex w-full min-w-0 flex-col p-2", className)} {...props} />;
}

function SidebarGroupLabel({ className, ...props }: ComponentProps<"div">) {
  const { state, isMobile } = useSidebar();
  if (state === "collapsed" && !isMobile) return null;

  return (
    <div
      data-slot="sidebar-group-label"
      className={cn(
        "flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70",
        className,
      )}
      {...props}
    />
  );
}

function SidebarMenu({ className, ...props }: ComponentProps<"ul">) {
  return <ul data-slot="sidebar-menu" className={cn("flex w-full min-w-0 flex-col gap-1", className)} {...props} />;
}

function SidebarMenuItem({ className, ...props }: ComponentProps<"li">) {
  return <li data-slot="sidebar-menu-item" className={cn("group/menu-item relative", className)} {...props} />;
}

function SidebarMenuButton({
  render,
  isActive = false,
  tooltip,
  className,
  ...props
}: ComponentProps<"button"> & {
  /** Another element, a link say (`render={<Link to=… />}`). */
  render?: useRender.RenderProp;
  isActive?: boolean;
  tooltip?: string;
}) {
  const { state, isMobile } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;

  const button = useRender({
    defaultTagName: "button",
    render,
    props: {
      "data-slot": "sidebar-menu-button",
      "data-active": isActive,
      className: cn(
        "peer/menu-button flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-sm outline-none",
        "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        "data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground",
        "[&>svg]:size-4 [&>svg]:shrink-0",
        // Collapsing the sidebar shrinks its own width, but the button's
        // text label needs hiding explicitly - it doesn't just disappear
        // on its own, it'd otherwise wrap/overflow the icon-only rail.
        collapsed && "size-8 justify-center p-2 [&>span:not([data-slot=avatar])]:hidden",
        className,
      ),
      ...props,
    },
  });

  if (!tooltip || !collapsed) return button;

  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="right" align="center">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

function SidebarMenuAction({ className, render, ...props }: ComponentProps<"button"> & { render?: useRender.RenderProp }) {
  const { state, isMobile } = useSidebar();
  const collapsed = state === "collapsed" && !isMobile;
  const action = useRender({
    defaultTagName: "button",
    render,
    props: {
      ...props,
      "data-slot": "sidebar-menu-action",
      className: cn(
        "absolute top-1 right-1 flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-foreground outline-none",
        "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        "peer-hover/menu-button:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0",
        className,
      ),
    },
  });
  return collapsed ? null : action;
}

function SidebarMenuSub({ className, ...props }: ComponentProps<"ul">) {
  const { state, isMobile } = useSidebar();
  if (state === "collapsed" && !isMobile) return null;

  return (
    <ul
      data-slot="sidebar-menu-sub"
      className={cn(
        // Its rows reach the sidebar's right edge as the entry above them does: only the left is inset (the 1px makes up for the shift).
        "mr-px ml-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border py-0.5 pl-2.5",
        className,
      )}
      {...props}
    />
  );
}

function SidebarMenuSubItem({ className, ...props }: ComponentProps<"li">) {
  return <li data-slot="sidebar-menu-sub-item" className={cn("group/menu-sub-item relative", className)} {...props} />;
}

function SidebarMenuSubButton({
  render,
  isActive = false,
  className,
  ...props
}: ComponentProps<"a"> & { render?: useRender.RenderProp; isActive?: boolean }) {
  return useRender({
    defaultTagName: "a",
    render,
    props: {
      "data-slot": "sidebar-menu-sub-button",
      "data-active": isActive,
      className: cn(
        "flex h-7 min-w-0 items-center gap-2 overflow-hidden rounded-md px-2 text-sm outline-none",
        "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
        "data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground",
        "[&>svg]:size-4 [&>svg]:shrink-0",
        className,
      ),
      ...props,
    },
  });
}

export {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
};
