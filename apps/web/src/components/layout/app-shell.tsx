"use client";

import { cn } from "cn";
import {
  Bell,
  BookOpen,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileBarChart,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  Library,
  LogOut,
  Mail,
  Menu,
  Mic,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Presentation,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  User,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { initials } from "@/lib/format";
import { logoutAction } from "@/server/actions/auth";
import { markNotificationsReadAction } from "@/server/actions/manage";
import { ImpersonationBanner } from "./impersonation-banner";
import { PwaRegister } from "./pwa-register";
import type { NavSection } from "./nav";

const ICONS: Record<string, LucideIcon> = {
  "layout-dashboard": LayoutDashboard,
  "book-open": BookOpen,
  presentation: Presentation,
  "graduation-cap": GraduationCap,
  gauge: Gauge,
  "building-2": Building2,
  library: Library,
  users: Users,
  "shield-check": ShieldCheck,
  "scroll-text": ScrollText,
  settings: Settings,
  "user-cog": UserCog,
  "file-bar-chart": FileBarChart,
  mail: Mail,
  upload: Upload,
};

export type ShellUser = {
  displayName: string;
  email: string;
  title: string | null;
  roleLabel: string;
  canCapture: boolean;
  impersonatorName: string | null;
  institutionName?: string | null;
  branchName?: string | null;
  className?: string | null;
};

export type ShellNotification = {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  createdAt: string;
  read: boolean;
};

export type ShellContext = {
  institutionName?: string;
  branchName?: string;
  className?: string;
  semester?: string;
};

export function AppShell({
  user,
  nav,
  notifications,
  context,
  children,
}: {
  user: ShellUser;
  nav: NavSection[];
  notifications: ShellNotification[];
  context?: ShellContext;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const pathname = usePathname();

  // Restore sidebar collapsed preference from local storage
  useEffect(() => {
    try {
      const saved = localStorage.getItem("ll_sidebar_collapsed");
      if (saved === "true") setCollapsed(true);
    } catch {
      // localStorage may be disabled
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("ll_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const branchContext = context?.branchName ?? user.branchName;
  const classContext = context?.className ?? user.className;

  return (
    <TooltipProvider delay={200}>
      <PwaRegister />
      {user.impersonatorName && (
        <ImpersonationBanner viewingAs={user.displayName} adminName={user.impersonatorName} />
      )}
      <div className="flex min-h-screen bg-background text-foreground">
        {/* Desktop Sidebar */}
        <aside
          className={cn(
            "no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border/80 bg-sidebar transition-all duration-200 ease-in-out lg:flex",
            collapsed ? "w-[72px]" : "w-64",
          )}
        >
          <SidebarContent
            nav={nav}
            pathname={pathname}
            canCapture={user.canCapture}
            collapsed={collapsed}
            onToggleCollapse={toggleCollapsed}
            branchContext={branchContext}
            classContext={classContext}
          />
        </aside>

        {/* Mobile Drawer */}
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent side="left" className="w-72 bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <SidebarContent
              nav={nav}
              pathname={pathname}
              canCapture={user.canCapture}
              collapsed={false}
              onNavigate={() => setMobileOpen(false)}
              branchContext={branchContext}
              classContext={classContext}
            />
          </SheetContent>
        </Sheet>

        {/* Main Content Area */}
        <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border/70 bg-background/85 px-4 backdrop-blur-md md:px-6">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="size-5" />
            </Button>

            {/* Branch / Class Breadcrumb context in header on desktop */}
            {(branchContext || classContext) && (
              <div className="hidden items-center gap-1.5 text-xs text-muted-foreground md:flex">
                <Building2 className="size-3.5 text-primary" />
                <span className="font-medium text-foreground">{branchContext ?? "College"}</span>
                {classContext && (
                  <>
                    <span>/</span>
                    <span className="rounded bg-muted px-1.5 py-0.5 font-medium text-foreground">
                      {classContext}
                    </span>
                  </>
                )}
              </div>
            )}

            <button
              onClick={() => setPaletteOpen(true)}
              className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border border-input bg-card px-3 text-sm text-muted-foreground shadow-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-2"
              aria-label="Open command palette"
            >
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate text-left">Search lectures, courses, people…</span>
              <kbd className="hidden rounded border border-border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground sm:inline">
                Ctrl K
              </kbd>
            </button>

            <div className="ml-auto flex items-center gap-1">
              <ThemeToggle />
              <Notifications items={notifications} />
              <UserMenu user={user} />
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-8">{children}</main>
        </div>

        {/* Mobile Bottom Tab Bar */}
        <MobileTabBar
          nav={nav}
          pathname={pathname}
          canCapture={user.canCapture}
          unreadCount={notifications.filter((n) => !n.read).length}
          onOpenSearch={() => setPaletteOpen(true)}
          onOpenMenu={() => setMobileOpen(true)}
        />

        {/* Command Palette */}
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          nav={nav}
          canCapture={user.canCapture}
        />
      </div>
    </TooltipProvider>
  );
}

function SidebarContent({
  nav,
  pathname,
  canCapture,
  collapsed,
  onToggleCollapse,
  onNavigate,
  branchContext,
  classContext,
}: {
  nav: NavSection[];
  pathname: string;
  canCapture: boolean;
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  branchContext?: string | null;
  classContext?: string | null;
}) {
  return (
    <div className="flex h-full flex-col">
      {/* Brand Header */}
      <div className={cn("flex h-14 items-center border-b border-border/70", collapsed ? "justify-center px-2" : "justify-between px-4")}>
        {!collapsed ? (
          <>
            <Logo href={nav[0]?.items[0]?.href ?? "/"} />
            {onToggleCollapse && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onToggleCollapse}
                className="size-8 text-muted-foreground hover:text-foreground"
                aria-label="Collapse sidebar"
              >
                <PanelLeftClose className="size-4" />
              </Button>
            )}
          </>
        ) : (
          onToggleCollapse && (
            <Tooltip>
              <TooltipTrigger render={
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={onToggleCollapse}
                  className="size-8 text-muted-foreground hover:text-foreground"
                  aria-label="Expand sidebar"
                >
                  <PanelLeftOpen className="size-4" />
                </Button>
              } />
              <TooltipContent side="right">Expand sidebar</TooltipContent>
            </Tooltip>
          )
        )}
      </div>

      {/* Branch & Class Context Badge */}
      {!collapsed && (branchContext || classContext) && (
        <div className="mx-3 mt-3 rounded-xl border border-border/80 bg-accent/30 p-2.5 text-xs shadow-xs">
          <div className="flex items-center gap-1.5 font-medium text-foreground">
            <Building2 className="size-3.5 text-primary shrink-0" />
            <span className="truncate">{branchContext ?? "College"}</span>
          </div>
          {classContext && (
            <div className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
              <GraduationCap className="size-3 shrink-0" />
              <span className="truncate">{classContext}</span>
            </div>
          )}
        </div>
      )}

      {/* Quick Action Button */}
      {canCapture && (
        <div className={cn("pt-3", collapsed ? "px-2" : "px-3")}>
          {collapsed ? (
            <Tooltip>
              <TooltipTrigger render={
                <Link
                  href="/faculty/lectures/new"
                  onClick={onNavigate}
                  className={cn(buttonVariants({ size: "icon" }), "size-10 w-full rounded-xl bg-primary shadow-xs")}
                  aria-label="Start new lecture"
                >
                  <Plus className="size-5" />
                </Link>
              } />
              <TooltipContent side="right">Start new lecture</TooltipContent>
            </Tooltip>
          ) : (
            <Link
              href="/faculty/lectures/new"
              onClick={onNavigate}
              className={cn(buttonVariants({ size: "lg" }), "h-10 w-full rounded-xl shadow-xs font-medium")}
            >
              <Plus className="size-4 mr-1.5" /> Start new lecture
            </Link>
          )}
        </div>
      )}

      {/* Navigation Sections */}
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-2 py-4">
        {nav.map((section) => (
          <div key={section.title} className="mb-4">
            {!collapsed && (
              <p className="mb-1.5 px-2 text-[11px] font-semibold tracking-wider text-muted-foreground/80 uppercase">
                {section.title}
              </p>
            )}
            <ul className="grid gap-1">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard;
                const active = item.exact
                  ? pathname === item.href
                  : pathname === item.href || pathname.startsWith(item.href + "/");

                if (collapsed) {
                  return (
                    <li key={item.href}>
                      <Tooltip>
                        <TooltipTrigger render={
                          <Link
                            href={item.href}
                            onClick={onNavigate}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex size-10 items-center justify-center rounded-xl transition-all",
                              active
                                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-xs"
                                : "text-sidebar-foreground/75 hover:bg-muted hover:text-sidebar-foreground",
                            )}
                          >
                            <Icon className="size-4.5" />
                            <span className="sr-only">{item.label}</span>
                          </Link>
                        } />
                        <TooltipContent side="right">{item.label}</TooltipContent>
                      </Tooltip>
                    </li>
                  );
                }

                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-all",
                        active
                          ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-xs"
                          : "text-sidebar-foreground/75 hover:bg-muted hover:text-sidebar-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}

function MobileTabBar({
  nav,
  pathname,
  canCapture,
  unreadCount,
  onOpenSearch,
  onOpenMenu,
}: {
  nav: NavSection[];
  pathname: string;
  canCapture: boolean;
  unreadCount: number;
  onOpenSearch: () => void;
  onOpenMenu: () => void;
}) {
  const homeHref = nav[0]?.items[0]?.href ?? "/";
  const coursesHref =
    nav.flatMap((s) => s.items).find((i) => i.href.includes("courses"))?.href ?? homeHref;

  const isHomeActive = pathname === homeHref;
  const isCoursesActive = pathname.startsWith(coursesHref);

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="no-print fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center justify-around border-t border-border/80 bg-background/95 backdrop-blur-md px-2 lg:hidden"
    >
      <Link
        href={homeHref}
        className={cn(
          "flex flex-col items-center justify-center gap-1 text-xs transition-colors",
          isHomeActive ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <LayoutDashboard className="size-5" />
        <span>Home</span>
      </Link>

      <Link
        href={coursesHref}
        className={cn(
          "flex flex-col items-center justify-center gap-1 text-xs transition-colors",
          isCoursesActive ? "font-semibold text-primary" : "text-muted-foreground hover:text-foreground",
        )}
      >
        <BookOpen className="size-5" />
        <span>Courses</span>
      </Link>

      {/* Middle Action Button */}
      {canCapture ? (
        <Link
          href="/faculty/lectures/new"
          className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md transition-transform active:scale-95"
          aria-label="New lecture"
        >
          <Plus className="size-6" />
        </Link>
      ) : (
        <button
          onClick={onOpenSearch}
          className="flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary shadow-xs transition-transform active:scale-95"
          aria-label="Search"
        >
          <Search className="size-5" />
        </button>
      )}

      <button
        onClick={onOpenSearch}
        className="flex flex-col items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <Search className="size-5" />
        <span>Search</span>
      </button>

      <button
        onClick={onOpenMenu}
        className="relative flex flex-col items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
      >
        <Menu className="size-5" />
        {unreadCount > 0 && (
          <span className="absolute top-0 right-2 size-2 rounded-full bg-primary ring-2 ring-background" />
        )}
        <span>Menu</span>
      </button>
    </nav>
  );
}

function ThemeToggle() {
  const { setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Change theme" />}>
        <Sun className="dark:hidden size-4.5" />
        <Moon className="hidden dark:block size-4.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        <DropdownMenuItem onClick={() => setTheme("light")}>
          <Sun className="size-4 mr-2" /> Light
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("dark")}>
          <Moon className="size-4 mr-2" /> Dark
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("system")}>
          <Monitor className="size-4 mr-2" /> System
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Notifications({ items }: { items: ShellNotification[] }) {
  const router = useRouter();
  const [list, setList] = useState(items);
  useEffect(() => setList(items), [items]);
  const unread = list.filter((n) => !n.read).length;

  const markAll = async () => {
    setList((l) => l.map((n) => ({ ...n, read: true })));
    await markNotificationsReadAction("all");
    router.refresh();
  };

  const open = async (n: ShellNotification) => {
    if (!n.read) {
      setList((l) => l.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      void markNotificationsReadAction([n.id]);
    }
    if (n.link) router.push(n.link);
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
            className="relative"
          />
        }
      >
        <Bell className="size-4.5" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground ring-2 ring-background">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0 shadow-lg">
        <div className="flex items-center justify-between border-b border-border/80 px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 && (
            <button onClick={markAll} className="text-xs font-medium text-primary hover:underline">
              Mark all as read
            </button>
          )}
        </div>
        {list.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            <Bell className="mx-auto mb-2 size-5 text-muted-foreground/60" />
            You&apos;re all caught up. Lecture alerts and study questions appear here.
          </div>
        ) : (
          <ul className="max-h-96 overflow-y-auto divide-y divide-border/60">
            {list.map((n) => (
              <li key={n.id}>
                <button
                  onClick={() => open(n)}
                  className={cn(
                    "flex w-full gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/60",
                    !n.read && "bg-accent/25",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1.5 size-2 shrink-0 rounded-full",
                      n.read ? "bg-transparent" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-foreground", !n.read && "font-semibold")}>
                      {n.title}
                    </span>
                    {n.body && (
                      <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground leading-relaxed">
                        {n.body}
                      </span>
                    )}
                    <span className="mt-1 block text-[11px] text-muted-foreground/80">
                      {new Date(n.createdAt).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

function UserMenu({ user }: { user: ShellUser }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            className="ml-1 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            aria-label="Account menu"
          />
        }
      >
        <Avatar className="size-8 ring-1 ring-border shadow-xs">
          <AvatarFallback className="bg-primary/10 text-xs font-semibold text-primary">
            {initials(user.displayName)}
          </AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 shadow-lg">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="py-2.5">
            <p className="truncate text-sm font-semibold text-foreground">{user.displayName}</p>
            <p className="truncate text-xs font-normal text-muted-foreground">{user.email}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="inline-block rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground">
                {user.roleLabel}
              </span>
              {user.impersonatorName && (
                <span className="rounded-md bg-warning/20 px-1.5 py-0.5 text-[11px] font-medium text-warning-foreground dark:text-warning">
                  Impersonating
                </span>
              )}
            </div>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <UserCog className="size-4 mr-2" /> Profile & security
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => logoutAction()}>
          <LogOut className="size-4 mr-2" />
          {user.impersonatorName ? "Return to my account" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CommandPalette({
  open,
  onOpenChange,
  nav,
  canCapture,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  nav: NavSection[];
  canCapture: boolean;
}) {
  const router = useRouter();
  const { setTheme } = useTheme();
  const [query, setQuery] = useState("");

  const go = (href: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(href);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command Palette"
      description="Search lectures, courses, people or run quick actions"
    >
      <CommandInput
        placeholder="Type a command or search lectures, courses, people…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>No matching results found.</CommandEmpty>

        {query.trim().length >= 2 && (
          <CommandGroup heading="Global Search">
            <CommandItem
              value={`search ${query}`}
              onSelect={() => go(`/search?q=${encodeURIComponent(query.trim())}`)}
            >
              <Search className="size-4 mr-2" /> Search everywhere for “{query.trim()}”
            </CommandItem>
          </CommandGroup>
        )}

        {/* Quick Actions */}
        <CommandGroup heading="Actions">
          {canCapture && (
            <>
              <CommandItem onSelect={() => go("/faculty/lectures/new")}>
                <Plus className="size-4 mr-2 text-primary" /> Start new lecture
              </CommandItem>
              <CommandItem onSelect={() => go("/faculty/lectures/new?mode=recording")}>
                <Mic className="size-4 mr-2 text-primary" /> Upload a lecture recording
              </CommandItem>
              <CommandItem onSelect={() => go("/faculty/lectures/new?mode=materials")}>
                <Upload className="size-4 mr-2 text-primary" /> Upload slides & board photos
              </CommandItem>
            </>
          )}
          <CommandItem
            onSelect={() => {
              setTheme((t) => (t === "dark" ? "light" : "dark"));
              onOpenChange(false);
            }}
          >
            <Sun className="size-4 mr-2 dark:hidden" />
            <Moon className="size-4 mr-2 hidden dark:block" />
            Toggle dark / light theme
          </CommandItem>
          <CommandItem onSelect={() => go("/settings")}>
            <Settings className="size-4 mr-2" /> Profile & security settings
          </CommandItem>
        </CommandGroup>

        <CommandSeparator />

        {/* Navigation Sections (Lectures, Courses, Administration, Insights) */}
        {nav.map((s) => (
          <CommandGroup key={s.title} heading={s.title}>
            {s.items.map((i) => {
              const Icon = ICONS[i.icon] ?? LayoutDashboard;
              return (
                <CommandItem key={i.href} onSelect={() => go(i.href)}>
                  <Icon className="size-4 mr-2 text-muted-foreground" /> {i.label}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
