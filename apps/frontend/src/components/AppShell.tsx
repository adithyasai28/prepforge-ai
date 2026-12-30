import type { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router";
import {
  Brain,
  BookOpen,
  Network,
  CalendarDays,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Sparkles,
  User,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/intelligence", label: "Insights", icon: Brain, end: false },
  { to: "/plan", label: "Role planner", icon: CalendarDays, end: false },
  { to: "/design", label: "Failure lab", icon: Network, end: false },
  { to: "/reviews", label: "Daily review", icon: BookOpen, end: false },
  { to: "/history", label: "History", icon: History, end: false },
  { to: "/resumes", label: "Resumes", icon: FileText, end: false },
  { to: "/profile", label: "Profile", icon: User, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate("/login");
  }

  return (
    <div className="flex min-h-screen bg-[#08090D] text-[#F4F5FA]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 flex-col border-r border-[#272B38] bg-[#101218] md:flex">
        <div className="flex items-center gap-2.5 border-b border-[#272B38] px-5 py-4">
          <div className="grid size-8 place-items-center rounded-lg bg-[#8B7CFF]/15 text-[#8B7CFF] ring-1 ring-[#8B7CFF]/30">
            <Sparkles className="size-4" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight text-[#F4F5FA]">PrepForge AI</p>
            <p className="font-mono text-[10px] text-[#9298A8]">interview studio</p>
          </div>
        </div>

        <nav className="flex flex-1 flex-col gap-1 p-3">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-[#171A23] text-[#F4F5FA] ring-1 ring-[#272B38]"
                    : "text-[#9298A8] hover:bg-[#171A23]/60 hover:text-[#F4F5FA]"
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-[#272B38] p-3">
          <div className="mb-2 rounded-lg bg-[#171A23] px-3 py-2">
            <p className="truncate text-xs font-medium text-[#F4F5FA]">{user?.username}</p>
            <p className="truncate text-[11px] text-[#9298A8]">
              {user?.experienceYears ?? 0} yrs exp
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-[#9298A8] transition-colors hover:bg-[#1D2230] hover:text-[#FF647C]"
          >
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Nav */}
        <header className="flex items-center justify-between border-b border-[#272B38] bg-[#101218] px-4 py-3 md:hidden">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-[#8B7CFF]" />
            <span className="text-sm font-semibold">PrepForge AI</span>
          </div>
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
            {NAV_ITEMS.map(({ to, icon: Icon, end, label }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label} aria-label={label}
                className={({ isActive }) =>
                  cn(
                    "rounded-md p-2 transition-colors",
                    isActive ? "bg-[#171A23] text-[#8B7CFF]" : "text-[#9298A8]"
                  )
                }
              >
                <Icon className="size-4" />
              </NavLink>
            ))}
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
