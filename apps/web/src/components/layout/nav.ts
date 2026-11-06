import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; icon: string; exact?: boolean };
export type NavSection = { title: string; items: NavItem[] };

/** Navigation is derived from roles/permissions (server-side authorization still applies on every page). */
export function navFor(roles: string[], permissions: Permission[]): NavSection[] {
  const sections: NavSection[] = [];
  // System roles, or custom roles that carry teaching/learning permissions.
  if (roles.includes("faculty") || roles.includes("ta") || permissions.includes("lectures.capture") || permissions.includes("lectures.review")) {
    sections.push({
      title: "Teaching",
      items: [
        { href: "/faculty", label: "Dashboard", icon: "layout-dashboard", exact: true },
        { href: "/faculty/courses", label: "My courses", icon: "book-open" },
        { href: "/faculty/lectures", label: "Lectures", icon: "presentation" },
      ],
    });
  }
  if (roles.includes("student") || permissions.includes("learning.access")) {
    sections.push({
      title: "Learning",
      items: [
        { href: "/student", label: "Dashboard", icon: "layout-dashboard", exact: true },
        { href: "/student/courses", label: "My courses", icon: "graduation-cap" },
      ],
    });
  }
  if (roles.includes("hod") || permissions.includes("lectures.approve" as Permission)) {
    sections.push({
      title: "Approvals",
      items: [{ href: "/hod/approvals", label: "Review queue", icon: "shield-check" }],
    });
  }
  if (permissions.includes("reports.view") || permissions.includes("analytics.course")) {
    sections.push({ title: "Insights", items: [{ href: "/reports", label: "Reports", icon: "file-bar-chart" }] });
  }
  if (permissions.includes("admin.access")) {
    sections.push({
      title: "Administration",
      items: [
        { href: "/admin", label: "Overview", icon: "gauge", exact: true },
        { href: "/admin/structure", label: "Institution", icon: "building-2" },
        { href: "/admin/courses", label: "Courses & offerings", icon: "library" },
        { href: "/admin/users", label: "People", icon: "users" },
        { href: "/admin/roles", label: "Roles & permissions", icon: "shield-check" },
        { href: "/admin/import", label: "Import lists", icon: "upload" },
        { href: "/admin/outbox", label: "Email outbox", icon: "mail" },
        { href: "/admin/audit", label: "Audit log", icon: "scroll-text" },
        { href: "/admin/settings", label: "Settings", icon: "settings" },
      ],
    });
  }
  sections.push({ title: "Account", items: [{ href: "/settings", label: "Profile & security", icon: "user-cog" }] });
  return sections;
}
