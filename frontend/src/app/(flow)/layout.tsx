// The link → recipe → pantry → results screens (location is hidden, decision #19).
// Each page sets its own width: most are one narrow, phone-friendly column
// (max-w-3xl); the plan page uses two columns on wide screens (#60).
export default function FlowLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-7xl px-4 pt-2 pb-12 sm:px-6 lg:px-8">{children}</div>;
}
