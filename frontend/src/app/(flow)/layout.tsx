// The link → recipe → pantry → results screens (location is hidden, decision #19) share one narrow,
// phone-friendly column.
export default function FlowLayout({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto w-full max-w-3xl px-4 pt-2 pb-12 sm:px-6">{children}</div>;
}
