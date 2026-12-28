// The sidebar is built from this list and filtered by the permissions the backend returns.
// ready: false items show as "Phase N" and cannot be clicked until that module is built.
export interface NavItem {
  label: string;
  href: string;
  permission?: string; // leave out = every signed-in user
  ready: boolean;
  phase: string;
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", ready: true, phase: "1" },
  { label: "Research", href: "/research", permission: "research:read", ready: true, phase: "1" },
  { label: "Coverage", href: "/coverage", permission: "research:read", ready: true, phase: "1" },
  { label: "New Case Research", href: "/cases/new", permission: "cases:write", ready: true, phase: "4" },
  { label: "My Cases", href: "/cases", permission: "cases:read", ready: true, phase: "4" },
  { label: "Assigned Cases", href: "/cases/assigned", permission: "case.read_assigned", ready: false, phase: "4" },
  { label: "Global Legal Library", href: "/library", permission: "library.search", ready: false, phase: "2" },
  { label: "Search Similar Cases", href: "/precedents", permission: "precedent.search", ready: false, phase: "4" },
  { label: "Sentencing Intelligence", href: "/sentencing", permission: "sentencing.view", ready: false, phase: "5" },
  { label: "Defence Research", href: "/defence", permission: "defence.research", ready: false, phase: "5" },
  { label: "Prosecution Research", href: "/prosecution", permission: "prosecution.research", ready: false, phase: "5" },
  { label: "Judicial Analysis", href: "/judicial", permission: "judicial.analysis", ready: false, phase: "5" },
  { label: "AI Legal Assistant", href: "/assistant", permission: "library.search", ready: false, phase: "3" },
  { label: "Legal Comparison", href: "/comparison", permission: "comparison.use", ready: false, phase: "5" },
  { label: "Reports", href: "/reports", permission: "report.generate", ready: false, phase: "6" },
];

export const ADMIN_ITEMS: NavItem[] = [
  { label: "Users", href: "/admin/users", permission: "admin.users", ready: false, phase: "1" },
  { label: "Audit log", href: "/admin/audit", permission: "admin.logs", ready: false, phase: "1" },
  { label: "Legal sources", href: "/admin/sources", permission: "admin.sources", ready: false, phase: "2" },
  { label: "AI configuration", href: "/admin/ai", permission: "admin.ai_config", ready: false, phase: "3" },
];

export const allowed = (items: NavItem[], perms: string[]) =>
  items.filter((i) => !i.permission || perms.includes(i.permission));