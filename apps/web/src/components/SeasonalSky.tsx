import type { Season } from "@usercue/shared";
import { useEffect, useRef, useState } from "react";

const COLOURS: Record<Season, string[]> = {
  christmas: ["#ffffff"],
  halloween: ["#ea580c", "#c2410c", "#d97706", "#92400e"],
  easter: ["#f9a8d4", "#c4b5fd", "#fde68a", "#a7f3d0"],
};

interface Flake {
  x: number;
  y: number;
  size: number;
  speed: number;
  sway: number;
  angle: number;
  spin: number;
  colour: string;
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
  );
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    const update = () => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}

export function SeasonalSky({ season }: { season: Season }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context || reduced) return;
    const colours = COLOURS[season];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = 0;

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      element.width = Math.round(width * ratio);
      element.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };
    resize();

    const spawn = (anywhere: boolean): Flake => ({
      x: Math.random() * width,
      y: anywhere ? Math.random() * height : -12,
      size: season === "christmas" ? 1.2 + Math.random() * 2.2 : 3 + Math.random() * 3.5,
      speed: 0.35 + Math.random() * 0.75,
      sway: Math.random() * Math.PI * 2,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.04,
      colour: colours[Math.floor(Math.random() * colours.length)] ?? "#ffffff",
    });
    const flakes = Array.from({ length: Math.round(Math.min(48, width / 28)) }, () => spawn(true));

    const draw = (flake: Flake) => {
      context.fillStyle = flake.colour;
      context.beginPath();
      if (season === "christmas") {
        context.arc(flake.x, flake.y, flake.size, 0, Math.PI * 2);
        context.fill();
        context.stroke();
        return;
      }
      context.ellipse(flake.x, flake.y, flake.size, flake.size / 2, flake.angle, 0, Math.PI * 2);
      context.fill();
    };

    const tick = (now: number) => {
      const step = last ? Math.min(now - last, 50) / 16.7 : 1;
      last = now;
      context.clearRect(0, 0, width, height);
      context.strokeStyle = "rgb(0 0 0 / 0.12)";
      context.lineWidth = 0.6;
      for (const flake of flakes) {
        flake.y += flake.speed * step;
        flake.sway += 0.012 * step;
        flake.x += Math.sin(flake.sway) * 0.45 * step;
        flake.angle += flake.spin * step;
        if (flake.y > height + 12) Object.assign(flake, spawn(false));
        draw(flake);
      }
      frame = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (!document.hidden) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [season, reduced]);

  if (reduced) return null;
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="pointer-events-none fixed inset-0 z-30 size-full opacity-80"
    />
  );
}
