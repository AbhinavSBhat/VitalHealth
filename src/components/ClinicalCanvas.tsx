import { useEffect, useRef } from 'react';

interface QuadFace {
  p: number[][];
  c: string;
}

export function ClinicalCanvas({ dark }: { dark: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const box = boxRef.current;
    if (!canvas || !box) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 1;
    let height = 1;
    let rafId = 0;

    const resize = () => {
      const rect = box.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(rect.width, 1);
      height = Math.max(rect.height, 1);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const TAU = Math.PI * 2;
    const cylinder = (
      rTop: number,
      rBot: number,
      h: number,
      yCenter: number,
      segs: number,
      colorFn: (ang: number) => string,
    ): QuadFace[] =>
      Array.from({ length: segs }, (_, i) => {
        const a0 = (i / segs) * TAU;
        const a1 = ((i + 1) / segs) * TAU;
        return {
          p: [
            [Math.cos(a0) * rTop, yCenter - h / 2, Math.sin(a0) * rTop],
            [Math.cos(a1) * rTop, yCenter - h / 2, Math.sin(a1) * rTop],
            [Math.cos(a1) * rBot, yCenter + h / 2, Math.sin(a1) * rBot],
            [Math.cos(a0) * rBot, yCenter + h / 2, Math.sin(a0) * rBot],
          ],
          c: colorFn((a0 + a1) / 2),
        };
      });

    const disc = (radius: number, yPos: number, segs: number, color: string): QuadFace => ({
      p: Array.from({ length: segs }, (_, i) => {
        const a = (i / segs) * TAU;
        return [Math.cos(a) * radius, yPos, Math.sin(a) * radius];
      }),
      c: color,
    });

    const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
    const t0 = performance.now();

    const draw = (now: number) => {
      if (!canvas.isConnected) return;
      const t = reducedMotion ? 1.2 : (now - t0) / 1000;
      const bob = Math.sin(t * 1.3) * 8;
      const push = reducedMotion ? 10 : (Math.sin(t * 1.6) + 1) * 14;
      const rx = 0.24 + Math.sin(t * 0.7) * 0.05;
      const ry = 0.35 + Math.sin(t * 0.65) * 0.28;
      const rz = -0.62 + Math.cos(t * 0.5) * 0.04;
      const scale = height / 330;

      const rotate = (pt: number[]): number[] => {
        let [x, y, z] = pt;
        let c = Math.cos(rx);
        let s = Math.sin(rx);
        [y, z] = [y * c - z * s, y * s + z * c];
        c = Math.cos(ry);
        s = Math.sin(ry);
        [x, z] = [x * c + z * s, -x * s + z * c];
        c = Math.cos(rz);
        s = Math.sin(rz);
        [x, y] = [x * c - y * s, x * s + y * c];
        return [x * scale, (y + bob) * scale, z * scale];
      };

      const project = (pt: number[]): [number, number] => {
        const p = 640 / (640 + pt[2]);
        return [width / 2 + pt[0] * p, height / 2 + pt[1] * p];
      };

      const spec = (a: number) => Math.max(0, Math.cos(a - 0.5)) ** 4;
      const glassColor = (a: number) =>
        dark
          ? `rgba(190,215,255,${0.12 + spec(a) * 0.38})`
          : `rgba(37,86,224,${0.08 + spec(a) * 0.32})`;

      const fluidH = Math.max(28, 78 - push);
      const faces: QuadFace[] = [
        ...cylinder(26, 26, 6, -132 + push, 24, (a) => hsl(222, 80, 46 + Math.cos(a) * 14)),
        disc(26, -135 + push, 24, hsl(222, 85, 62)),
        ...cylinder(6.5, 6.5, 86, -88 + push, 14, (a) => hsl(215, 18, 72 + Math.cos(a) * 18)),
        ...cylinder(19, 19, 13, -44 + push, 22, (a) => hsl(222, 40, 18 + Math.cos(a) * 8)),
        ...cylinder(18.6, 18.6, fluidH, 41 - fluidH / 2, 22, (a) =>
          hsl(222, 90, 54 + Math.cos(a) * 14, 0.92),
        ),
        ...cylinder(33, 33, 6, -68, 26, (a) =>
          dark
            ? `rgba(226,232,240,${0.68 + Math.cos(a) * 0.2})`
            : `rgba(255,255,255,${0.86 + Math.cos(a) * 0.12})`,
        ),
        ...cylinder(22, 22, 118, -9, 26, glassColor),
        ...cylinder(22, 10, 16, 58, 22, glassColor),
        ...cylinder(10, 10, 16, 74, 16, (a) => hsl(215, 20, 74 + Math.cos(a) * 14)),
        ...cylinder(2.2, 1.2, 64, 114, 12, (a) => hsl(215, 25, 80 + Math.cos(a) * 15)),
      ];

      ctx.clearRect(0, 0, width, height);

      const projected = faces
        .map((face) => {
          const pts3 = face.p.map(rotate);
          const avgZ = pts3.reduce((acc, p) => acc + p[2], 0) / pts3.length;
          return { pts2: pts3.map(project), z: avgZ, c: face.c };
        })
        .sort((a, b) => b.z - a.z);

      for (const poly of projected) {
        ctx.beginPath();
        poly.pts2.forEach(([x, y], idx) => {
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = poly.c;
        ctx.fill();
      }

      if (!reducedMotion) {
        rafId = requestAnimationFrame(draw);
      }
    };

    resize();
    window.addEventListener('resize', resize);
    rafId = requestAnimationFrame(draw);

    return () => {
      window.removeEventListener('resize', resize);
      cancelAnimationFrame(rafId);
    };
  }, [dark]);

  return (
    <div ref={boxRef} className="relative h-[280px] w-full">
      <canvas ref={canvasRef} className="h-full w-full" aria-hidden="true" />
    </div>
  );
}
