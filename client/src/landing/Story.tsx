import { useEffect, useRef, type ReactNode } from "react";
import { VegMark } from "../components/VegMark";

const PANELS: { title: string; body: ReactNode; extra?: ReactNode }[] = [
  {
    title: "Say what you feel like eating. Genie orders it.",
    body: "An AI assistant for Twiggy, food delivery in 6 Indian cities. Scroll to see how an order comes together.",
  },
  {
    title: "Ask the way you talk",
    body: "English, Hindi or Hinglish, typed or spoken. Genie looks through 3,000 dishes for your taste, your budget and your clock.",
    extra: <p className="w-fit rounded-2xl rounded-bl-sm bg-leaf-deep px-5 py-3 text-lg">Kuch teekha, ₹300 se kam, 30 minute mein</p>,
  },
  {
    title: "If you can't eat it, it can't reach your plate",
    body: "Your diet and allergies are checked by code on every dish. They are not left to the AI, so no clever message can put the peanuts back.",
  },
  {
    title: "Nothing is ordered until you say yes",
    body: "You see the exact order first. That preview works once, for exactly that cart. Above ₹2,000, Genie asks twice.",
    extra: (
      <div className="ticket w-full max-w-xs px-5 pt-4 text-ink">
        <div className="flex gap-2"><VegMark type="veg" /><span className="flex-1 font-semibold">Mysore Masala Dosa</span><span className="numbers">₹272</span></div>
        <p className="mt-2 flex justify-between border-t border-dashed border-steel-dark pt-2 text-lg font-bold"><span>Total</span><span className="numbers">₹272</span></p>
      </div>
    ),
  },
  {
    title: "Then watch it arrive",
    body: "Accepted, cooking, on the way, delivered. Every step shows up in the chat on its own, so you never have to ask.",
  },
];
const LAST = PANELS.length - 1;

/**
 * One pinned screen that plays while you scroll past it. The 3D code is loaded
 * after the text is visible, and only runs while this part is on screen.
 * People who prefer less motion, or have no WebGL, get the same story as plain
 * sections with at most one still picture.
 */
export function Story({ actions }: { actions: ReactNode }) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const track = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const panels = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    let stopped = false;
    let frame = 0;
    let cleanUp = () => {};

    const showPanels = (progress: number) => {
      panels.current.forEach((panel, i) => {
        if (!panel) return;
        const visible = Math.max(0, Math.min(1, (0.5 - Math.abs(progress - i)) / 0.2));
        panel.style.opacity = String(visible);
        panel.style.visibility = visible > 0.01 ? "visible" : "hidden"; // hidden buttons cannot be focused
        panel.style.translate = `0 ${(i - progress) * 48}px`;
      });
    };
    const scrolled = () => {
      const box = track.current!.getBoundingClientRect();
      return Math.max(0, Math.min(LAST, (-box.top / Math.max(1, box.height - innerHeight)) * LAST));
    };

    let progress = scrolled();
    let draw: ((seconds: number) => void) | null = null;
    let onScreen = true;

    const loop = (now: number) => {
      frame = 0;
      progress += (scrolled() - progress) * 0.12; // follow the scroll softly
      showPanels(progress);
      draw?.(now / 1000);
      if (onScreen && !document.hidden) frame = requestAnimationFrame(loop);
    };
    const wake = () => {
      if (!frame && !still && !stopped) frame = requestAnimationFrame(loop);
    };
    const watcher = new IntersectionObserver(([entry]) => {
      onScreen = entry!.isIntersecting;
      if (onScreen) wake();
    });
    if (!still) {
      watcher.observe(track.current!);
      document.addEventListener("visibilitychange", wake);
      showPanels(progress);
    }

    void import("./thaliScene")
      .then(({ createThaliScene }) => {
        if (stopped) return;
        const element = canvas.current!;
        const scene = createThaliScene(element);
        const pointer = { x: 0, y: 0 };
        const aim = { x: 0, y: 0 };
        const fit = () => {
          scene.resize(element.clientWidth, element.clientHeight);
          if (still) scene.render(0, 2, pointer);
        };
        const onPointer = (event: PointerEvent) => {
          if (event.pointerType !== "mouse") return;
          aim.x = (event.clientX / innerWidth) * 2 - 1;
          aim.y = (event.clientY / innerHeight) * 2 - 1;
        };
        const sizes = new ResizeObserver(fit);
        sizes.observe(element);
        addEventListener("pointermove", onPointer, { passive: true });
        fit();
        element.style.opacity = "1";
        draw = (seconds) => {
          pointer.x += (aim.x - pointer.x) * 0.05;
          pointer.y += (aim.y - pointer.y) * 0.05;
          scene.render(progress, seconds, pointer);
        };
        cleanUp = () => {
          sizes.disconnect();
          removeEventListener("pointermove", onPointer);
          scene.dispose();
        };
      })
      .catch(() => {}); // no WebGL: the words still tell the whole story

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      watcher.disconnect();
      document.removeEventListener("visibilitychange", wake);
      cleanUp();
    };
  }, [still]);

  const panel = (index: number) => {
    const { title, body, extra } = PANELS[index]!;
    const Heading = index === 0 ? "h1" : "h2";
    return (
      <>
        <Heading className={`font-display leading-[1.06] font-bold text-balance ${index === 0 ? "text-4xl sm:text-6xl xl:text-7xl" : "text-3xl sm:text-5xl xl:text-6xl"}`}>{title}</Heading>
        <p className="max-w-lg text-lg text-pretty text-white/90 sm:text-xl">{body}</p>
        {extra}
        {(index === 0 || index === LAST) && actions}
      </>
    );
  };

  if (still) {
    return (
      <section ref={track} className="bg-leaf text-white">
        <canvas ref={canvas} aria-hidden className="h-[70svh] w-full" style={{ opacity: 0 }} />
        <div className="mx-auto grid max-w-3xl gap-20 px-6 pb-24">{PANELS.map((_, i) => <div key={i} className="grid gap-5">{panel(i)}</div>)}</div>
      </section>
    );
  }

  return (
    <section ref={track} className="relative bg-leaf text-white" style={{ height: `${LAST * 115 + 100}svh` }}>
      <div className="sticky top-0 h-svh overflow-hidden">
        <canvas ref={canvas} aria-hidden className="absolute inset-0 size-full transition-opacity duration-700" style={{ opacity: 0 }} />
        {PANELS.map((_, i) => (
          <div key={i} ref={(element) => void (panels.current[i] = element)} className="absolute inset-x-0 bottom-0 grid gap-4 px-6 pb-10 sm:gap-5 lg:inset-y-0 lg:right-auto lg:w-[46%] lg:content-center lg:pb-0 lg:pl-[6vw]" style={i === 0 ? undefined : { opacity: 0, visibility: "hidden" }}>
            {panel(i)}
          </div>
        ))}
      </div>
    </section>
  );
}
