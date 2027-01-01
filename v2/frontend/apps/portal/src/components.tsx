import type { ReactNode } from "react";

export function Shield({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l8 3v6c0 4.5-3.2 7.7-8 9-4.8-1.3-8-4.5-8-9V6z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

export function Header({ right }: { right?: ReactNode }) {
  return (
    <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur sticky top-0 z-10">
      <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-3.5">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-700 text-white">
            <Shield className="h-5 w-5" />
          </span>
          <div className="leading-tight">
            <p className="text-sm font-bold text-slate-900">Northfield University</p>
            <p className="text-xs text-slate-500">Student Portal</p>
          </div>
        </div>
        {right}
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mx-auto max-w-5xl px-5 py-8 text-center text-xs text-slate-400">
      Academic project. Fictional university, synthetic accounts only.
    </footer>
  );
}

export function Spinner() {
  return (
    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
  );
}
