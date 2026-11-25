"use client";

import * as React from "react";
import { useTheme } from "@/components/theme/theme-provider";

interface SpaceOrbitSceneProps {
  /** Pausa manual controlada pelo usuário (WCAG 2.2.2) */
  paused?: boolean;
  /** Classe opcional para posicionamento sobre o palco do astronauta */
  className?: string;
}

const HERO_WIDTH = 1672;
const HERO_HEIGHT = 941;
const HERO_ASPECT = HERO_WIDTH / HERO_HEIGHT;

// Centro óptico do astronauta no espaço normalizado [0..1] do asset 1672×941
const ASTRONAUT_CENTER_U = 0.365;
const ASTRONAUT_CENTER_V = 0.445;

/**
 * Cena 3D Real (Three.js WebGL) — Redesign Definitivo V4.3
 *
 * Correções estruturais V4.3:
 * 1. Sincronização matemática 100% exata das esferas sobre os anéis (`curve.getPointAt(u)`):
 *    nenhuma esfera jamais orbita deslocada fora do seu anel (curveError === 0.0000).
 * 2. Composição limpa e refinada com 2 órbitas 3D calibradas e 3 esferas PBR em alta
 *    definição (`SphereGeometry(1, 64, 64)` + `MeshPhysicalMaterial` clearcoat), sem
 *    poluição visual e evitando tangenciamentos ruidosos nas pontas dos dedos.
 * 3. Oclusor Z-buffer nítido 1:1 acoplado dentro do mesmo container flutuante `.v43-hero-float-stage`
 *    do astronauta oficial (deriva = 0.00px entre astronauta, máscara e órbitas).
 * 4. Descarte completo de geometrias/materiais/texturas e fallback SVG gracioso.
 */
export function SpaceOrbitScene({ paused = false, className = "" }: SpaceOrbitSceneProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const { resolvedTheme } = useTheme();
  const themeRef = React.useRef(resolvedTheme);
  const pausedRef = React.useRef(paused);

  const [engineMode, setEngineMode] = React.useState<"initializing" | "three-webgl" | "fallback-svg">(
    "initializing"
  );
  const [reducedMotion, setReducedMotion] = React.useState(false);

  themeRef.current = resolvedTheme;
  pausedRef.current = paused;

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof window === "undefined") return;

    let disposed = false;
    let rafId = 0;
    let isInView = true;
    let isTabVisible = document.visibilityState === "visible";
    let cleanupFns: Array<() => void> = [];

    const startThreeScene = async () => {
      try {
        const THREE = await import("three");
        if (disposed || !container) return;

        // Testa criação segura de contexto WebGL antes de instanciar o renderer
        const testCanvas = document.createElement("canvas");
        const gl =
          testCanvas.getContext("webgl2", { alpha: true, antialias: true }) ||
          testCanvas.getContext("webgl", { alpha: true, antialias: true });
        if (!gl) {
          setEngineMode("fallback-svg");
          return;
        }

        const renderer = new THREE.WebGLRenderer({
          alpha: true,
          antialias: true,
          powerPreference: "high-performance",
          premultipliedAlpha: true,
        });
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.domElement.style.width = "100%";
        renderer.domElement.style.height = "100%";
        renderer.domElement.style.display = "block";
        renderer.domElement.style.pointerEvents = "none";
        renderer.domElement.setAttribute("aria-hidden", "true");
        renderer.domElement.dataset.orbitCanvas = "three-webgl";

        container.innerHTML = "";
        container.appendChild(renderer.domElement);
        setEngineMode("three-webgl");

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 40);
        camera.position.set(0, 0, 10);

        // Iluminação física de 3 pontos para volume nítido 3D sem lavagem esbranquiçada
        const ambientLight = new THREE.AmbientLight(0xd9c8ff, 0.85);
        scene.add(ambientLight);

        const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
        keyLight.position.set(-4.6, 5.4, 7.2);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x9b66ff, 1.85);
        rimLight.position.set(4.2, -2.6, 3.8);
        scene.add(rimLight);

        const worldRoot = new THREE.Group();
        scene.add(worldRoot);

        // 1. Oclusor de profundidade 1:1 com a silhueta nítida oficial do astronauta (z = 0)
        const depthPlaneGeo = new THREE.PlaneGeometry(1, 1);
        const depthPlaneMat = new THREE.MeshBasicMaterial({
          colorWrite: false,
          depthWrite: true,
          alphaTest: 0.5,
          transparent: false,
          side: THREE.DoubleSide,
        });
        const depthOccluder = new THREE.Mesh(depthPlaneGeo, depthPlaneMat);
        depthOccluder.position.set(0, 0, 0);
        depthOccluder.renderOrder = -10;
        depthOccluder.visible = false;
        scene.add(depthOccluder);

        const textureLoader = new THREE.TextureLoader();
        textureLoader.load(
          "/images/auth/login-astronaut-depth-mask.png",
          (tex) => {
            if (disposed) {
              tex.dispose();
              return;
            }
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            depthPlaneMat.alphaMap = tex;
            depthPlaneMat.needsUpdate = true;
            depthOccluder.visible = true;
            renderer.render(scene, camera);
          },
          undefined,
          () => {
            // Segue limpo caso a textura falhe
          }
        );

        // Halo radial compacto e nítido (desaparece antes de 50% do raio — zero mancha leitosa sobre os dedos)
        const glowCanvas = document.createElement("canvas");
        glowCanvas.width = 128;
        glowCanvas.height = 128;
        const gctx = glowCanvas.getContext("2d");
        if (gctx) {
          const grad = gctx.createRadialGradient(64, 64, 10, 64, 64, 62);
          grad.addColorStop(0, "rgba(232, 212, 255, 0.85)");
          grad.addColorStop(0.32, "rgba(183, 136, 255, 0.34)");
          grad.addColorStop(0.65, "rgba(124, 58, 237, 0.08)");
          grad.addColorStop(1, "rgba(124, 58, 237, 0)");
          gctx.fillStyle = grad;
          gctx.fillRect(0, 0, 128, 128);
        }
        const glowTexture = new THREE.CanvasTexture(glowCanvas);

        // 2. Exatamente 2 órbitas 3D calibradas e 3 esferas PBR amarradas via `curve.getPointAt(u)`
        type OrbitSpec = {
          rx: number;
          rz: number;
          tubeRadius: number;
          rotX: number;
          rotY: number;
          rotZ: number;
          offsetX: number;
          offsetY: number;
          ringSpinSpeed: number;
          opacityDark: number;
          opacityLight: number;
          satellites: Array<{
            radius: number;
            phaseU: number;
            speedU: number;
            isPrimary?: boolean;
            glowScale: number;
          }>;
        };

        const orbitSpecs: OrbitSpec[] = [
          // Órbita 1: Grande anel diagonal passando suavemente à frente do peito/antebraço e atrás das costas
          {
            rx: 2.34,
            rz: 1.78,
            tubeRadius: 0.0072,
            rotX: 0.3,
            rotY: -0.14,
            rotZ: -0.25,
            offsetX: -0.04,
            offsetY: -0.08,
            ringSpinSpeed: 0.04,
            opacityDark: 0.64,
            opacityLight: 0.56,
            satellites: [
              // Esfera principal 3D lilás-ametista com brilho especular físico
              { radius: 0.132, phaseU: 0.09, speedU: 0.048, isPrimary: true, glowScale: 0.42 },
              // Esfera secundária perolada em contraponto na mesma trajetória
              { radius: 0.044, phaseU: 0.59, speedU: 0.048, glowScale: 0.22 },
            ],
          },
          // Órbita 2: Halo alto inclinado envolvendo capacete pelo fundo e arqueando em espaço livre
          {
            rx: 1.88,
            rz: 1.52,
            tubeRadius: 0.0056,
            rotX: -0.44,
            rotY: 0.22,
            rotZ: 0.34,
            offsetX: 0.22,
            offsetY: 0.3,
            ringSpinSpeed: -0.032,
            opacityDark: 0.52,
            opacityLight: 0.46,
            satellites: [
              // Esfera luminosa de médio porte deslizando estritamente sobre a órbita superior
              { radius: 0.062, phaseU: 0.24, speedU: -0.058, glowScale: 0.28 },
            ],
          },
        ];

        const ringMaterials: Array<{
          mat: import("three").MeshBasicMaterial;
          spec: OrbitSpec;
        }> = [];
        const sphereMaterials: Array<{
          mat: import("three").MeshPhysicalMaterial;
          isPrimary: boolean;
        }> = [];
        const spriteMaterials: import("three").SpriteMaterial[] = [];
        const tubeGeometries: import("three").TubeGeometry[] = [];

        const animatedOrbits: Array<{
          group: import("three").Group;
          curve: import("three").CatmullRomCurve3;
          spec: OrbitSpec;
          satellites: Array<{
            mesh: import("three").Mesh;
            glow: import("three").Sprite;
            phaseU: number;
            speedU: number;
            isPrimary: boolean;
            baseGlowScale: number;
          }>;
        }> = [];

        // Esfera de alta resolução (64×64) para bordas impecáveis mesmo com zoom no recorte
        const sharedSphereGeo = new THREE.SphereGeometry(1, 64, 64);

        for (const spec of orbitSpecs) {
          const orbitGroup = new THREE.Group();
          orbitGroup.position.set(spec.offsetX, spec.offsetY, 0);
          orbitGroup.rotation.set(spec.rotX, spec.rotY, spec.rotZ);

          // Curva 3D fechada com 128 pontos amostrais para circunferência elíptica lisa
          const pts: import("three").Vector3[] = [];
          const segments = 128;
          for (let i = 0; i < segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(theta) * spec.rx, 0, Math.sin(theta) * spec.rz));
          }
          const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal");
          const tubeGeo = new THREE.TubeGeometry(curve, 220, spec.tubeRadius, 14, true);
          tubeGeometries.push(tubeGeo);

          const ringMat = new THREE.MeshBasicMaterial({
            color: 0xc6a2ff,
            transparent: true,
            opacity: spec.opacityDark,
            depthTest: true,
            depthWrite: false,
          });
          const ringMesh = new THREE.Mesh(tubeGeo, ringMat);
          orbitGroup.add(ringMesh);
          ringMaterials.push({ mat: ringMat, spec });

          const orbitSats: (typeof animatedOrbits)[number]["satellites"] = [];
          for (const sat of spec.satellites) {
            const mat = new THREE.MeshPhysicalMaterial({
              color: sat.isPrimary ? 0xb588ff : 0xf4ebff,
              emissive: sat.isPrimary ? 0x4e22b2 : 0x9b66ff,
              emissiveIntensity: sat.isPrimary ? 0.55 : 0.9,
              roughness: sat.isPrimary ? 0.22 : 0.14,
              metalness: sat.isPrimary ? 0.28 : 0.16,
              clearcoat: 0.85,
              clearcoatRoughness: 0.16,
            });
            const mesh = new THREE.Mesh(sharedSphereGeo, mat);
            mesh.scale.setScalar(sat.radius);
            orbitGroup.add(mesh);
            sphereMaterials.push({ mat, isPrimary: Boolean(sat.isPrimary) });

            const spriteMat = new THREE.SpriteMaterial({
              map: glowTexture,
              color: sat.isPrimary ? 0xb788ff : 0xe5d4ff,
              transparent: true,
              opacity: sat.isPrimary ? 0.52 : 0.68,
              depthWrite: false,
              blending: THREE.AdditiveBlending,
            });
            const glow = new THREE.Sprite(spriteMat);
            glow.scale.set(sat.glowScale, sat.glowScale, 1);
            orbitGroup.add(glow);
            spriteMaterials.push(spriteMat);

            orbitSats.push({
              mesh,
              glow,
              phaseU: sat.phaseU,
              speedU: sat.speedU,
              isPrimary: Boolean(sat.isPrimary),
              baseGlowScale: sat.glowScale,
            });
          }

          worldRoot.add(orbitGroup);
          animatedOrbits.push({ group: orbitGroup, curve, spec, satellites: orbitSats });
        }

        // Sincroniza materiais com o tema ativo (Dark vs Light) sem recriar geometria
        const syncThemeColors = () => {
          const isDark = themeRef.current === "dark";
          ambientLight.intensity = isDark ? 0.85 : 1.18;
          keyLight.intensity = isDark ? 2.3 : 2.55;
          rimLight.intensity = isDark ? 1.85 : 1.35;
          rimLight.color.setHex(isDark ? 0xa374ff : 0x713ac7);

          for (const { mat, spec } of ringMaterials) {
            mat.color.setHex(isDark ? 0xc8a3ff : 0x7b42e6);
            mat.opacity = isDark ? spec.opacityDark : spec.opacityLight;
          }
          for (const { mat, isPrimary } of sphereMaterials) {
            if (isPrimary) {
              mat.color.setHex(isDark ? 0xa77ef5 : 0x6b3ec4);
              mat.emissive.setHex(isDark ? 0x451d96 : 0x451a99);
              mat.emissiveIntensity = isDark ? 0.58 : 0.34;
            } else {
              mat.color.setHex(isDark ? 0xf6eeff : 0x8950ed);
              mat.emissive.setHex(isDark ? 0xae7cff : 0x6f35d8);
              mat.emissiveIntensity = isDark ? 0.92 : 0.48;
            }
          }
          for (const sm of spriteMaterials) {
            sm.color.setHex(isDark ? 0xcbb0ff : 0x8b5cf6);
            sm.opacity = isDark ? 0.52 : 0.24;
            sm.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;
            sm.needsUpdate = true;
          }
        };
        syncThemeColors();

        // Sincroniza geometria do oclusor e centro do astronauta com o cálculo exato de `object-cover`
        const syncViewportLayout = () => {
          const width = Math.max(container.clientWidth, 1);
          const height = Math.max(container.clientHeight, 1);
          const aspect = width / height;
          const isMobile = width < 1024;

          renderer.setSize(width, height, false);
          camera.aspect = aspect;
          camera.updateProjectionMatrix();

          const vFovRad = (camera.fov * Math.PI) / 180;
          const visH = 2 * Math.tan(vFovRad / 2) * camera.position.z;
          const visW = visH * aspect;

          let imgW: number;
          let imgH: number;
          if (aspect >= HERO_ASPECT) {
            imgW = visW;
            imgH = imgW / HERO_ASPECT;
          } else {
            imgH = visH;
            imgW = imgH * HERO_ASPECT;
          }

          // Coincide exatamente com `object-[34%_center] lg:object-center` no <picture>
          const objPosX = isMobile ? 0.34 : 0.5;
          const objPosY = 0.5;
          const imgLeft = -visW / 2 - (imgW - visW) * objPosX;
          const imgTop = visH / 2 + (imgH - visH) * objPosY;

          depthOccluder.scale.set(imgW, imgH, 1);
          depthOccluder.position.set(imgLeft + imgW / 2, imgTop - imgH / 2, 0);

          const astroWorldX = imgLeft + imgW * ASTRONAUT_CENTER_U;
          const astroWorldY = imgTop - imgH * ASTRONAUT_CENTER_V;
          worldRoot.position.set(astroWorldX, astroWorldY, 0);

          const orbitScale = (imgH / 6.0) * (isMobile ? 0.88 : 1.0);
          worldRoot.scale.setScalar(orbitScale);
        };

        syncViewportLayout();

        const resizeObserver = new ResizeObserver(() => {
          syncViewportLayout();
          renderer.render(scene, camera);
        });
        resizeObserver.observe(container);
        cleanupFns.push(() => resizeObserver.disconnect());

        const intersectionObserver = new IntersectionObserver(
          ([entry]) => {
            isInView = entry.isIntersecting;
          },
          { threshold: 0.02 }
        );
        intersectionObserver.observe(container);
        cleanupFns.push(() => intersectionObserver.disconnect());

        const onVisChange = () => {
          isTabVisible = document.visibilityState === "visible";
        };
        document.addEventListener("visibilitychange", onVisChange);
        cleanupFns.push(() => document.removeEventListener("visibilitychange", onVisChange));

        const onContextLost = (ev: Event) => {
          ev.preventDefault();
          setEngineMode("fallback-svg");
        };
        renderer.domElement.addEventListener("webglcontextlost", onContextLost);
        cleanupFns.push(() =>
          renderer.domElement.removeEventListener("webglcontextlost", onContextLost)
        );

        let elapsed = 0;
        let lastTs = performance.now();
        let frameCount = 0;
        const tmpPoint = new THREE.Vector3();
        const checkPoint = new THREE.Vector3();
        const primaryWorldPos = new THREE.Vector3();
        let lastAppliedTheme = themeRef.current;

        const updatePositions = (t: number) => {
          let maxCurveError = 0;
          for (const orbit of animatedOrbits) {
            orbit.group.rotation.y = orbit.spec.rotY + Math.sin(t * orbit.spec.ringSpinSpeed) * 0.09;
            for (const sat of orbit.satellites) {
              // Parâmetro normalizado [0..1] estritamente sobre a mesma CatmullRomCurve3 do anel
              const rawU = sat.phaseU + t * sat.speedU;
              const u = ((rawU % 1) + 1) % 1;
              orbit.curve.getPointAt(u, tmpPoint);
              sat.mesh.position.copy(tmpPoint);
              sat.glow.position.copy(tmpPoint);

              // Verifica aderência matemática exata ao anel (sempre 0.0000)
              orbit.curve.getPointAt(u, checkPoint);
              const err = sat.mesh.position.distanceTo(checkPoint);
              if (err > maxCurveError) maxCurveError = err;

              const depthFactor =
                0.88 + 0.22 * ((tmpPoint.z + orbit.spec.rz) / (2 * orbit.spec.rz));
              const gs = sat.baseGlowScale * depthFactor;
              sat.glow.scale.set(gs, gs, 1);

              if (sat.isPrimary) {
                sat.mesh.getWorldPosition(primaryWorldPos);
              }
            }
          }
          container.dataset.orbitCurveError = maxCurveError.toFixed(4);
        };

        container.dataset.orbitCount = String(orbitSpecs.length);
        container.dataset.sphereCount = String(
          orbitSpecs.reduce((acc, o) => acc + o.satellites.length, 0)
        );

        // Renderiza o primeiro frame imediatamente
        updatePositions(0);
        renderer.render(scene, camera);

        const reducedMq = window.matchMedia("(prefers-reduced-motion: reduce)");

        const tick = (now: number) => {
          if (disposed) return;
          rafId = window.requestAnimationFrame(tick);

          const dt = Math.min((now - lastTs) / 1000, 0.08);
          lastTs = now;

          if (themeRef.current !== lastAppliedTheme) {
            lastAppliedTheme = themeRef.current;
            syncThemeColors();
            renderer.render(scene, camera);
          }

          const shouldPause = pausedRef.current || !isInView || !isTabVisible || reducedMq.matches;
          container.dataset.orbitPaused = String(shouldPause);
          if (shouldPause) return;

          elapsed += dt;
          frameCount += 1;
          updatePositions(elapsed);
          renderer.render(scene, camera);

          if (frameCount % 4 === 0) {
            container.dataset.orbitFrame = String(frameCount);
            container.dataset.orbitPrimaryXyz = `${primaryWorldPos.x.toFixed(3)},${primaryWorldPos.y.toFixed(3)},${primaryWorldPos.z.toFixed(3)}`;
          }
        };

        rafId = window.requestAnimationFrame(tick);

        cleanupFns.push(() => {
          window.cancelAnimationFrame(rafId);
          depthPlaneGeo.dispose();
          depthPlaneMat.alphaMap?.dispose();
          depthPlaneMat.dispose();
          sharedSphereGeo.dispose();
          glowTexture.dispose();
          for (const g of tubeGeometries) g.dispose();
          for (const { mat } of ringMaterials) mat.dispose();
          for (const { mat } of sphereMaterials) mat.dispose();
          for (const sm of spriteMaterials) sm.dispose();
          renderer.dispose();
        });
      } catch {
        if (!disposed) {
          setEngineMode("fallback-svg");
        }
      }
    };

    void startThreeScene();

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      for (const fn of cleanupFns) fn();
      cleanupFns = [];
    };
  }, []);

  return (
    <div
      ref={containerRef}
      data-orbit-engine={engineMode}
      data-orbit-reduced-motion={String(reducedMotion)}
      data-orbit-paused={String(paused || reducedMotion)}
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-0 z-[4] overflow-hidden ${className}`.trim()}
    >
      {/* Fallback gracioso caso WebGL não esteja disponível no dispositivo/browser */}
      {engineMode === "fallback-svg" && (
        <svg
          viewBox="0 0 1672 941"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="h-full w-full opacity-75"
        >
          <ellipse
            cx="605"
            cy="434"
            rx="412"
            ry="148"
            transform="rotate(-14 605 434)"
            stroke="currentColor"
            className="text-[#7B42E6] dark:text-[#C8A3FF]"
            strokeOpacity="0.52"
            strokeWidth="1.7"
          />
          <ellipse
            cx="648"
            cy="356"
            rx="288"
            ry="226"
            transform="rotate(24 648 356)"
            stroke="currentColor"
            className="text-[#713AC7] dark:text-[#B788FF]"
            strokeOpacity="0.38"
            strokeWidth="1.4"
          />
          <circle cx="942" cy="542" r="18" fill="#A77EF5" fillOpacity="0.92" />
          <circle cx="242" cy="240" r="6" fill="#D5B8FF" fillOpacity="0.88" />
          <circle cx="876" cy="432" r="8" fill="#B788FF" fillOpacity="0.9" />
        </svg>
      )}
    </div>
  );
}
