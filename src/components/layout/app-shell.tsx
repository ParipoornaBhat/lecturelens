"use client";

import { cn } from "cn";
import {
  Bell,
  BookOpen,
  Building2,
  Gauge,
  GraduationCap,
  LayoutDashboard,
  FileBarChart,
  Library,
  Mail,
  Upload,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Plus,
  Presentation,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sun,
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
import { initials } from "@/lib/format";
import { logoutAction } from "@/server/actions/auth";
import { markNotificationsReadAction } from "@/server/actions/manage";
import { ImpersonationBanner } from "./impersonation-banner";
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

export type ShellUser = { displayName: string; email: string; title: string | null; roleLabel: string; canCapture: boolean; impersonatorName: string | null };
export type ShellNotification = { id: string; title: string; body: string | null; link: string | null; createdAt: string; read: boolean };

export function AppShell({
  user,
  nav,
  notifications,
  children,
}: {
  user: ShellUser;
  nav: NavSection[];
  notifications: ShellNotification[];
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const pathname = usePathname();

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

  return (
    <>
    {user.impersonatorName && <ImpersonationBanner viewingAs={user.displayName} adminName={user.impersonatorName} />}
    <div className="flex min-h-screen bg-background">
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r bg-sidebar lg:flex">
        <SidebarContent nav={nav} pathname={pathname} canCapture={user.canCapture} />
      </aside>
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContent nav={nav} pathname={pathname} canCapture={user.canCapture} onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur-md md:px-6">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <button
            onClick={() => setPaletteOpen(true)}
            className="flex h-9 w-full max-w-sm items-center gap-2 rounded-lg border bg-card px-3 text-sm text-muted-foreground transition-colors hover:bg-muted"
          >
            <Search className="size-4" />
            <span className="flex-1 text-left">Search or go to…</span>
            <kbd className="hidden rounded border bg-muted px-1.5 font-mono text-[10px] sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Notifications items={notifications} />
            <UserMenu user={user} />
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 md:px-8">{children}</main>
      </div>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} nav={nav} canCapture={user.canCapture} />
    </div>
    </>
  );
}

function SidebarContent({
  nav,
  pathname,
  canCapture,
  onNavigate,
}: {
  nav: NavSection[];
  pathname: string;
  canCapture: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center border-b px-5">
        <Logo href={nav[0]?.items[0]?.href ?? "/"} />
      </div>
      {canCapture && (
        <div className="px-3 pt-4">
          <Link href="/faculty/lectures/new" onClick={onNavigate} className={cn(buttonVariants({ size: "lg" }), "h-10 w-full")}>
            <Plus /> Start new lecture
          </Link>
        </div>
      )}
      <nav className="scrollbar-thin flex-1 overflow-y-auto px-3 py-4">
        {nav.map((section) => (
          <div key={section.title} className="mb-5">
            <p className="mb-1.5 px-2 text-[11px] font-medium tracking-wider text-muted-foreground uppercase">{section.title}</p>
            <ul className="grid gap-0.5">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard;
                const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                          : "text-sidebar-foreground/80 hover:bg-muted hover:text-sidebar-foreground",
                      )}
                    >
                      <Icon className="size-4" />
                      {item.label}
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

function ThemeToggle() {
  const { setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Change theme" />}>
        <Sun className="dark:hidden" />
        <Moon className="hidden dark:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        <DropdownMenuItem onClick={() => setTheme("light")}>
          <Sun /> Light
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("dark")}>
          <Moon /> Dark
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("system")}>
          <Monitor /> System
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
      <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`} className="relative" />}>
        <Bell />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-semibold text-primary-foreground ring-2 ring-background">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <p className="text-sm font-medium">Notifications</p>
          {unread > 0 && (
            <button onClick={markAll} className="text-xs text-primary hover:underline">Mark all as read</button>
          )}
        </div>
        {list.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted-foreground">
            <Bell className="mx-auto mb-2 size-5" />
            You&apos;re all caught up. Processing results and student questions appear here.
          </div>
        ) : (
          <ul className="max-h-96 overflow-y-auto">
            {list.map((n) => (
              <li key={n.id} className="border-b last:border-0">
                <button onClick={() => open(n)} className={cn("flex w-full gap-3 px-4 py-3 text-left text-sm transition-colors hover:bg-muted/60", !n.read && "bg-accent/30")}>
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} />
                  <span className="min-w-0 flex-1">
                    <span className={cn("block", !n.read && "font-medium")}>{n.title}</span>
                    {n.body && <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{n.body}</span>}
                    <span className="mt-1 block text-xs text-muted-foreground">{new Date(n.createdAt).toLocaleString()}</span>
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
      <DropdownMenuTrigger render={<button className="ml-1 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50" aria-label="Account menu" />}>
        <Avatar className="size-8">
          <AvatarFallback className="bg-accent text-xs font-medium text-accent-foreground">{initials(user.displayName)}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="py-2">
            <p className="truncate text-sm font-medium text-foreground">{user.displayName}</p>
            <p className="truncate text-xs font-normal">{user.email}</p>
            <p className="mt-1 text-xs font-normal text-primary">{user.roleLabel}</p>
            {user.impersonatorName && <p className="mt-1 text-xs font-normal text-warning-foreground dark:text-warning">Viewing as · read-only</p>}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push("/settings")}>
          <UserCog /> Profile & security
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => logoutAction()}>
          <LogOut /> {user.impersonatorName ? "Return to my account" : "Sign out"}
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
  const [query, setQuery] = useState("");
  const go = (href: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(href);
  };
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Go to" description="Jump to a page or search">
      <CommandInput placeholder="Search lectures, notes, transcripts… or jump to a page" value={query} onValueChange={setQuery} />
      <CommandList>
        <CommandEmpty>Press Enter to search everything.</CommandEmpty>
        {query.trim().length >= 2 && (
          <CommandGroup heading="Search">
            <CommandItem value={`search ${query}`} onSelect={() => go(`/search?q=${encodeURIComponent(query.trim())}`)}>
              <Search /> Search everywhere for “{query.trim()}”
            </CommandItem>
          </CommandGroup>
        )}
        {canCapture && (
          <CommandGroup heading="Actions">
            <CommandItem onSelect={() => go("/faculty/lectures/new")}>
              <Plus /> Start new lecture
            </CommandItem>
          </CommandGroup>
        )}
        {nav.map((s) => (
          <CommandGroup key={s.title} heading={s.title}>
            {s.items.map((i) => {
              const Icon = ICONS[i.icon] ?? LayoutDashboard;
              return (
                <CommandItem key={i.href} onSelect={() => go(i.href)}>
                  <Icon /> {i.label}
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
