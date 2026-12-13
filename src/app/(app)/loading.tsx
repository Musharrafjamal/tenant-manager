export default function Loading() {
  return (
    <div className="animate-pulse pt-14" aria-busy="true" aria-label="Loading">
      <div className="h-9 w-40 rounded-xl bg-line" />
      <div className="mt-6 h-28 rounded-[22px] bg-line/70" />
      <div className="mt-6 grid grid-cols-2 gap-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-36 rounded-[22px] bg-line/70" />
        ))}
      </div>
    </div>
  );
}
