export function Skel({ w = '100%', h = 16, r = 8, className = '' }: { w?: number | string; h?: number | string; r?: number; className?: string }) {
  return <span className={`skel ${className}`} style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />;
}

export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="card skel-card" aria-hidden="true">
      <Skel w="40%" h={14} />
      {Array.from({ length: lines }, (_, i) => (
        <Skel key={i} w={`${85 - i * 15}%`} h={12} />
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading">
      <Skel w="45%" h={28} />
      <CardSkeleton lines={2} />
      <CardSkeleton />
      <CardSkeleton />
    </div>
  );
}
