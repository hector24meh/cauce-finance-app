"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FULL_TOUR, moduleTourFor, type TourStep } from "@/config/tours";
import { setTourStatusAction } from "@/features/onboarding/actions";
import { cn } from "@/lib/utils";

interface TourContextValue {
  startFull: () => void;
  startModule: () => void;
  hasModuleTour: boolean;
  moduleName: string | null;
  fullTourSeen: boolean;
}

const TourContext = createContext<TourContextValue | null>(null);

const NO_TOUR: TourContextValue = { startFull: () => undefined, startModule: () => undefined, hasModuleTour: false, moduleName: null, fullTourSeen: true };

/** Fuera del área privada (sin proveedor) no hay recorridos: los botones de ayuda no se muestran. */
export function useTour() {
  return useContext(TourContext) ?? NO_TOUR;
}

/** Visible y con tamaño (la barra lateral oculta en móvil no cuenta). */
function findTarget(target?: string): HTMLElement | null {
  if (!target) return null;
  const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`));
  return els.find((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  }) ?? null;
}

/**
 * Recorrido guiado: resalta un elemento por paso con un tooltip. No bloquea la aplicación (el
 * oscurecido deja pasar los clics), se cierra con Esc y se navega con las flechas.
 */
export function TourProvider({ children, autoStart, fullTourSeen }: { children: ReactNode; autoStart: boolean; fullTourSeen: boolean }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const router = useRouter();
  const [tour, setTour] = useState<{ kind: "full" | "module"; steps: TourStep[] } | null>(null);
  const [index, setIndex] = useState(0);
  const [seen, setSeen] = useState(fullTourSeen);
  const started = useRef(false);
  const moduleTour = moduleTourFor(pathname);

  const startFull = useCallback(() => {
    if (pathname !== "/") router.push("/?recorrido=1");
    else {
      setTour({ kind: "full", steps: FULL_TOUR });
      setIndex(0);
    }
  }, [pathname, router]);
  const startModule = useCallback(() => {
    if (!moduleTour) return;
    setTour({ kind: "module", steps: moduleTour.steps });
    setIndex(0);
  }, [moduleTour]);

  // Primera visita al inicio después del asistente, o ?recorrido=1 (desde Ayuda o el asistente).
  useEffect(() => {
    if (started.current || pathname !== "/") return;
    if (search.get("recorrido") === "1" || autoStart) {
      started.current = true;
      setTour({ kind: "full", steps: FULL_TOUR });
      setIndex(0);
      if (search.get("recorrido") === "1") router.replace("/", { scroll: false });
    }
  }, [pathname, search, autoStart, router]);

  const close = useCallback(
    (status: "completed" | "dismissed") => {
      if (tour?.kind === "full") {
        setSeen(true);
        void setTourStatusAction(status);
      }
      setTour(null);
    },
    [tour],
  );

  return (
    <TourContext.Provider value={{ startFull, startModule, hasModuleTour: !!moduleTour, moduleName: moduleTour?.name ?? null, fullTourSeen: seen }}>
      {children}
      {tour && <TourOverlay steps={tour.steps} index={index} setIndex={setIndex} onClose={close} />}
    </TourContext.Provider>
  );
}

function TourOverlay({ steps, index, setIndex, onClose }: { steps: TourStep[]; index: number; setIndex: (i: number) => void; onClose: (s: "completed" | "dismissed") => void }) {
  const step = steps[index];
  const last = index === steps.length - 1;
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = findTarget(step.target);
    if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setRect(findTarget(step.target)?.getBoundingClientRect() ?? null);
        setViewport({ w: window.innerWidth, h: window.innerHeight });
      });
    };
    measure();
    const t = window.setTimeout(measure, 350); // tras el desplazamiento suave
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [step]);

  useEffect(() => {
    card.current?.focus();
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose("dismissed");
      else if (e.key === "ArrowRight" && !last) setIndex(index + 1);
      else if (e.key === "ArrowLeft" && index > 0) setIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, last, onClose, setIndex]);

  const pad = 6;
  const mobile = viewport.w > 0 && viewport.w < 640;
  const width = Math.min(360, viewport.w - 24);
  let style: React.CSSProperties = {};
  if (rect && !mobile) {
    const below = viewport.h - rect.bottom > 220 || rect.top < 220;
    const left = Math.min(Math.max(rect.left, 12), viewport.w - width - 12);
    style = below ? { top: Math.min(rect.bottom + pad + 10, viewport.h - 200), left, width } : { bottom: viewport.h - rect.top + pad + 10, left, width };
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60]" aria-live="polite">
      {rect ? (
        <div
          className="absolute rounded-lg ring-2 ring-primary transition-all duration-300 ease-out"
          style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2, boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.45)" }}
        />
      ) : (
        <div className="absolute inset-0 bg-black/45 transition-opacity duration-300" />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        className={cn(
          "pointer-events-auto absolute rounded-xl border bg-popover p-5 text-popover-foreground shadow-xl outline-none animate-in fade-in-0 zoom-in-95 duration-200",
          mobile ? "inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)]" : !rect && "top-1/2 left-1/2 w-[min(400px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2",
        )}
        style={mobile || !rect ? undefined : style}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-medium text-muted-foreground">Paso {index + 1} de {steps.length}</p>
          <button type="button" onClick={() => onClose("dismissed")} aria-label="Cerrar recorrido" className="-m-1 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            <X className="size-4" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-1.5 text-[15px] font-semibold">{step.title}</h2>
        <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
        <div className="mt-4 flex gap-1" aria-hidden>
          {steps.map((_, i) => (
            <span key={i} className={cn("h-1 flex-1 rounded-full transition-colors", i <= index ? "bg-primary" : "bg-secondary")} />
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!last && (
            <button type="button" onClick={() => onClose("dismissed")} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
              Omitir tutorial
            </button>
          )}
          <div className="flex-1" />
          {index > 0 && <Button size="sm" variant="ghost" onClick={() => setIndex(index - 1)}><ArrowLeft /> Anterior</Button>}
          {last ? (
            <Button size="sm" onClick={() => onClose("completed")}>Finalizar recorrido</Button>
          ) : (
            <Button size="sm" onClick={() => setIndex(index + 1)}>Siguiente <ArrowRight /></Button>
          )}
        </div>
      </div>
    </div>
  );
}
