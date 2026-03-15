import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";

export function AnimatedNumber({ value, duration = 600 }: { value: number; duration?: number }) {
  const [display, setDisplay] = useState(0);
  const prevRef = useRef(0);

  useEffect(() => {
    const start = prevRef.current;
    const end = value;
    if (start === end) return;

    const startTime = performance.now();
    const animate = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(start + (end - start) * eased));
      if (progress < 1) requestAnimationFrame(animate);
      else prevRef.current = end;
    };
    requestAnimationFrame(animate);
  }, [value, duration]);

  return <span>{display}</span>;
}

export function FadeIn({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setVisible(true), delay);
    return () => clearTimeout(t);
  }, [delay]);

  return (
    <div
      className={`transition-all duration-500 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"} ${className}`}
    >
      {children}
    </div>
  );
}

export function StaggeredList({ children, staggerMs = 60 }: { children: ReactNode[]; staggerMs?: number }) {
  return (
    <>
      {children.map((child, i) => (
        <FadeIn key={i} delay={i * staggerMs}>
          {child}
        </FadeIn>
      ))}
    </>
  );
}

export function PulseIndicator({ active, color = "emerald" }: { active: boolean; color?: string }) {
  if (!active) return null;
  const colorClasses: Record<string, string> = {
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    red: "bg-red-500",
    blue: "bg-blue-500",
    primary: "bg-primary",
  };
  return (
    <span className="relative flex h-2.5 w-2.5">
      <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${colorClasses[color] || colorClasses.emerald}`} />
      <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${colorClasses[color] || colorClasses.emerald}`} />
    </span>
  );
}

const SEEN_KEY = "ai-iaq-seen-features";
const FEATURE_VERSION = "2";

function getSeenFeatures(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || "{}");
  } catch { return {}; }
}

export function markFeatureSeen(featureId: string) {
  const seen = getSeenFeatures();
  seen[featureId] = FEATURE_VERSION;
  localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
}

export function isFeatureSeen(featureId: string): boolean {
  return getSeenFeatures()[featureId] === FEATURE_VERSION;
}

export function useFeatureDot(featureId: string): { show: boolean; markSeen: () => void } {
  const [show, setShow] = useState(!isFeatureSeen(featureId));
  const markSeen = useCallback(() => {
    markFeatureSeen(featureId);
    setShow(false);
  }, [featureId]);
  return { show, markSeen };
}

export function UpdateDot({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return (
    <span className="absolute -top-1 -right-1 flex h-3 w-3" data-testid="update-dot">
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
      <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
    </span>
  );
}

export function SkeletonCard({ lines = 3, className = "" }: { lines?: number; className?: string }) {
  return (
    <div className={`rounded-lg border bg-card p-4 space-y-3 ${className}`}>
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-md bg-muted animate-pulse" />
        <div className="flex-1 space-y-2">
          <div className="h-4 w-3/4 bg-muted animate-pulse rounded" />
          <div className="h-3 w-1/2 bg-muted animate-pulse rounded" />
        </div>
      </div>
      {Array.from({ length: lines - 1 }).map((_, i) => (
        <div key={i} className="h-3 bg-muted animate-pulse rounded" style={{ width: `${65 + Math.random() * 30}%` }} />
      ))}
    </div>
  );
}

export function SwipeableCard({
  children,
  onSwipeLeft,
  onSwipeRight,
  leftLabel,
  rightLabel,
  leftColor = "bg-red-500",
  rightColor = "bg-emerald-500",
}: {
  children: ReactNode;
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  leftLabel?: string;
  rightLabel?: string;
  leftColor?: string;
  rightColor?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const startX = useRef(0);
  const currentX = useRef(0);
  const [offset, setOffset] = useState(0);
  const [swiping, setSwiping] = useState(false);

  const threshold = 80;

  const handleTouchStart = (e: React.TouchEvent) => {
    startX.current = e.touches[0].clientX;
    currentX.current = startX.current;
    setSwiping(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!swiping) return;
    currentX.current = e.touches[0].clientX;
    const diff = currentX.current - startX.current;
    const clamped = Math.max(-150, Math.min(150, diff));
    setOffset(clamped);
  };

  const handleTouchEnd = () => {
    setSwiping(false);
    if (offset > threshold && onSwipeRight) {
      onSwipeRight();
    } else if (offset < -threshold && onSwipeLeft) {
      onSwipeLeft();
    }
    setOffset(0);
  };

  return (
    <div className="relative overflow-hidden rounded-lg" ref={containerRef}>
      {rightLabel && (
        <div className={`absolute inset-y-0 left-0 flex items-center px-4 text-white text-xs font-medium ${rightColor}`}>
          {offset > 20 && rightLabel}
        </div>
      )}
      {leftLabel && (
        <div className={`absolute inset-y-0 right-0 flex items-center px-4 text-white text-xs font-medium ${leftColor}`}>
          {offset < -20 && leftLabel}
        </div>
      )}
      <div
        className="relative bg-card transition-transform"
        style={{
          transform: `translateX(${offset}px)`,
          transition: swiping ? "none" : "transform 0.3s ease-out",
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {children}
      </div>
    </div>
  );
}

export function ProgressTimeline({
  steps,
}: {
  steps: { label: string; completed: boolean; active?: boolean }[];
}) {
  return (
    <div className="flex items-center gap-1 w-full" data-testid="progress-timeline">
      {steps.map((step, i) => (
        <div key={i} className="flex items-center gap-1 flex-1">
          <div className="flex flex-col items-center gap-1">
            <div
              className={`w-3 h-3 rounded-full border-2 transition-colors ${
                step.completed
                  ? "bg-emerald-500 border-emerald-500"
                  : step.active
                    ? "bg-primary border-primary animate-pulse"
                    : "bg-muted border-muted-foreground/30"
              }`}
            />
            <span className={`text-[10px] whitespace-nowrap ${step.completed ? "text-emerald-600 dark:text-emerald-400 font-medium" : step.active ? "text-primary font-medium" : "text-muted-foreground"}`}>
              {step.label}
            </span>
          </div>
          {i < steps.length - 1 && (
            <div className={`flex-1 h-0.5 -mt-4 ${step.completed ? "bg-emerald-500" : "bg-muted"}`} />
          )}
        </div>
      ))}
    </div>
  );
}

export function FloatingActionButton({
  onClick,
  icon,
  label,
}: {
  onClick: () => void;
  icon: ReactNode;
  label?: string;
}) {
  return (
    <button
      onClick={onClick}
      className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-full gradient-primary text-white px-5 py-3.5 text-sm font-semibold active:scale-95 transition-all"
      data-testid="fab-button"
    >
      {icon}
      {label && <span>{label}</span>}
    </button>
  );
}

export function HapticButton({
  children,
  onClick,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if ("vibrate" in navigator) {
      navigator.vibrate(10);
    }
    onClick?.(e);
  };

  return (
    <button onClick={handleClick} {...props}>
      {children}
    </button>
  );
}
