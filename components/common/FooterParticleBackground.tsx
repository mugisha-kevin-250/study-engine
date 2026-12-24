"use client";

import { useEffect, useRef } from "react";

export default function FooterParticleBackground({ variant = "footer" }: { variant?: "footer" | "global" }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let frame = 0;
    let renderer: import("three").WebGLRenderer | undefined;
    let observer: IntersectionObserver | undefined;
    let resizeObserver: ResizeObserver | undefined;
    let scene: import("three").Scene | undefined;
    let camera: import("three").OrthographicCamera | undefined;
    let objects: Array<{
      mesh: import("three").Mesh;
      x: number;
      y: number;
      z: number;
      speed: number;
      phase: number;
      radius: number;
    }> = [];
    let visible = true;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const start = async () => {
      try {
        const THREE = await import("three");
        if (disposed || !host) return;

        scene = new THREE.Scene();
        camera = new THREE.OrthographicCamera(-10, 10, 5, -5, 0.1, 100);
        camera.position.z = 30;

        renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: false,
          powerPreference: "low-power",
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.setAttribute("aria-hidden", "true");
        renderer.domElement.style.cssText =
          "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;";
        host.appendChild(renderer.domElement);

        const sphere = new THREE.SphereGeometry(1, 16, 12);
        const palette = variant === "global" ? [0x1d4ed8, 0x2563eb, 0x0284c7, 0x3b82f6, 0x0891b2] : [0x60a5fa, 0x38bdf8, 0x2563eb, 0x93c5fd, 0x22d3ee];

        const particleCount = variant === "global" ? 110 : 26;
        for (let i = 0; i < particleCount; i += 1) {
          const radius = variant === "global" ? 0.035 + Math.random() * 0.055 : 0.18 + Math.random() * 0.22;
          const material = new THREE.MeshBasicMaterial({
            color: palette[i % palette.length],
            transparent: true,
            opacity: variant === "global" ? 0.78 + Math.random() * 0.18 : 0.32 + Math.random() * 0.2,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(sphere, material);
          const item = {
            mesh,
            x: (Math.random() - 0.5) * 24,
            y: (Math.random() - 0.5) * 12,
            z: -Math.random() * 12,
            speed: variant === "global" ? 0.018 + Math.random() * 0.025 : 0.045 + Math.random() * 0.06,
            phase: Math.random() * Math.PI * 2,
            radius,
          };
          mesh.position.set(item.x, item.y, item.z);
          mesh.scale.setScalar(radius);
          scene.add(mesh);
          objects.push(item);
        }

        // A few larger, softly glowing spheres create the signature floating-dot depth.
        for (let i = 0; i < (variant === "global" ? 0 : 3); i += 1) {
          const material = new THREE.MeshBasicMaterial({
            color: i % 2 ? 0x2563eb : 0x38bdf8,
            transparent: true,
            opacity: 0.2 + Math.random() * 0.1,
            depthWrite: false,
          });
          const mesh = new THREE.Mesh(sphere, material);
          const item = {
            mesh,
            x: (Math.random() - 0.5) * 22,
            y: (Math.random() - 0.5) * 10,
            z: -5 - Math.random() * 8,
            speed: 0.025 + Math.random() * 0.035,
            phase: Math.random() * Math.PI * 2,
            radius: 0.5 + Math.random() * 0.35,
          };
          mesh.position.set(item.x, item.y, item.z);
          mesh.scale.setScalar(item.radius);
          scene.add(mesh);
          objects.push(item);
        }

        const resize = () => {
          if (!host || !renderer || !camera) return;
          const width = Math.max(host.clientWidth, 1);
          const height = Math.max(host.clientHeight, 1);
          const aspect = width / height;
          const viewHeight = variant === "global" ? 22 : 12;
          camera.left = (-viewHeight * aspect) / 2;
          camera.right = (viewHeight * aspect) / 2;
          camera.top = viewHeight / 2;
          camera.bottom = -viewHeight / 2;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height, false);
        };

        resize();
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);

        observer = new IntersectionObserver(
          ([entry]) => {
            visible = Boolean(entry?.isIntersecting);
            if (visible && !reduceMotion && !frame) frame = requestAnimationFrame(animate);
          },
          { rootMargin: "120px" },
        );
        observer.observe(host);

        let last = 0;
        const animate = (now: number) => {
          frame = 0;
          if (disposed || !renderer || !scene || !camera || !visible) return;
          const elapsed = Math.min((now - (last || now)) / 1000, 0.04);
          last = now;
          const time = now * 0.00025;

          objects.forEach((item, index) => {
            item.mesh.position.x = item.x + Math.sin(time * item.speed + item.phase) * (variant === "global" ? 0.72 : 0.7);
            item.mesh.position.y = item.y + Math.cos(time * item.speed * 0.8 + item.phase) * (variant === "global" ? 0.55 : 0.5);
            item.mesh.rotation.z += elapsed * item.speed * 0.12;
            const pulse = 1 + Math.sin(time * 0.45 + index) * 0.025;
            item.mesh.scale.setScalar(item.radius * pulse);
          });

          renderer.render(scene, camera);
          frame = requestAnimationFrame(animate);
        };

        if (!reduceMotion) frame = requestAnimationFrame(animate);
        else renderer.render(scene, camera);
      } catch {
        // The footer keeps its CSS gradient fallback if WebGL is unavailable.
      }
    };

    void start();

    return () => {
      disposed = true;
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      resizeObserver?.disconnect();
      objects.forEach(({ mesh }) => {
        mesh.geometry.dispose();
        (mesh.material as import("three").Material).dispose();
      });
      renderer?.dispose();
      if (renderer?.domElement.parentElement === host) host.removeChild(renderer.domElement);
      objects = [];
    };
  }, []);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      className={variant === "global" ? "st-global-particles pointer-events-none fixed inset-0 z-[8] overflow-hidden" : "st-footer-particles pointer-events-none absolute inset-0 z-0 overflow-hidden"}
    />
  );
}
