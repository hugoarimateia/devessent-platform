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
 * Cena 3D Real (Three.js WebGL) de Órbitas e Esferas ao Redor do Astronauta Oficial.
 *
 * Arquitetura técnica honesta e otimizada:
 * - O astronauta oficial (2D, preservado sem redesenho) é renderizado no palco HTML para LCP instantâneo.
 * - Esta camada WebGL 3D (carregada dinamicamente via `import("three")` apenas no cliente) constrói
 *   anéis orbitais 3D inclinados (`TubeGeometry`) e esferas 3D sombreadas (`SphereGeometry`) que orbitam
 *   continuamente em trajetórias elípticas tridimensionais (x, y, z) ao redor do centro do astronauta.
 * - Um plano oclusor de profundidade (`colorWrite: false, depthWrite: true`) sincronizado 1:1 com a
 *   silhueta do astronauta garante oclusão real de Z-buffer: quando um anel ou esfera cruza `z < 0`,
 *   passa por trás do capacete/ombros; ao cruzar `z > 0`, emerge à frente da mão e do traje.
 * - Performance e acessibilidade: DPR limitado a 2, pausa automática em aba inativa (`visibilitychange`),
 *   fora da viewport (`IntersectionObserver`), `prefers-reduced-motion: reduce`, e fallback gracioso
 *   quando WebGL não está disponível ou sofre `webglcontextlost`.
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

        // Iluminação física para volume real 3D nas esferas orbitais
        const ambientLight = new THREE.AmbientLight(0xd8c6ff, 0.95);
        scene.add(ambientLight);

        const keyLight = new THREE.DirectionalLight(0xf6ecff, 2.2);
        keyLight.position.set(-4.5, 5.2, 6.8);
        scene.add(keyLight);

        const rimLight = new THREE.PointLight(0x9b66ff, 3.6, 18);
        rimLight.position.set(3.2, -1.8, 3.4);
        scene.add(rimLight);

        // Grupo principal ancorado 1:1 no centro óptico do astronauta dentro do cover-frame
        const worldRoot = new THREE.Group();
        scene.add(worldRoot);

        // 1. Oclusor de profundidade 1:1 com a silhueta oficial do astronauta (z = 0)
        // Escreve somente no Z-buffer (`colorWrite: false`) para que órbitas e esferas
        // com z < 0 passem verdadeiramente atrás do capacete, mão e traje espacial.
        const depthPlaneGeo = new THREE.PlaneGeometry(1, 1);
        const depthPlaneMat = new THREE.MeshBasicMaterial({
          colorWrite: false,
          depthWrite: true,
          alphaTest: 0.42,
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
          },
          undefined,
          () => {
            // Se falhar o carregamento da máscara, mantém renderização limpa sem travar
          }
        );

        // Textura radial procedural para halo de luz suave nas esferas 3D
        const glowCanvas = document.createElement("canvas");
        glowCanvas.width = 128;
        glowCanvas.height = 128;
        const gctx = glowCanvas.getContext("2d");
        if (gctx) {
          const grad = gctx.createRadialGradient(64, 64, 4, 64, 64, 64);
          grad.addColorStop(0, "rgba(240, 224, 255, 0.95)");
          grad.addColorStop(0.28, "rgba(183, 136, 255, 0.58)");
          grad.addColorStop(0.62, "rgba(124, 58, 237, 0.16)");
          grad.addColorStop(1, "rgba(124, 58, 237, 0)");
          gctx.fillStyle = grad;
          gctx.fillRect(0, 0, 128, 128);
        }
        const glowTexture = new THREE.CanvasTexture(glowCanvas);

        // 2. Definição de 3 órbitas 3D inclinadas distintas ao redor do astronauta
        type OrbitSpec = {
          rx: number;
          rz: number;
          tubeRadius: number;
          rotX: number;
          rotY: number;
          rotZ: number;
          offsetY: number;
          offsetX: number;
          ringSpinSpeed: number;
          opacityDark: number;
          opacityLight: number;
          satellites: Array<{
            radius: number;
            phase: number;
            speed: number;
            isPrimary?: boolean;
            glowScale: number;
          }>;
        };

        const orbitSpecs: OrbitSpec[] = [
          // Órbita 1: Principal diagonal atravessando frente do peito/mão e contornando as costas
          {
            rx: 2.38,
            rz: 1.85,
            tubeRadius: 0.0085,
            rotX: 0.34,
            rotY: -0.18,
            rotZ: -0.34,
            offsetX: -0.1,
            offsetY: 0.04,
            ringSpinSpeed: 0.055,
            opacityDark: 0.62,
            opacityLight: 0.54,
            satellites: [
              // Esfera principal lilás-índigo 3D (inspirada no ponto focal direito das refs 01/02)
              { radius: 0.135, phase: 0.42, speed: 0.36, isPrimary: true, glowScale: 0.72 },
              // Satélite luminoso rápido contraponto
              { radius: 0.048, phase: 3.55, speed: 0.36, glowScale: 0.42 },
            ],
          },
          // Órbita 2: Halo alto inclinado envolvendo capacete e visor em profundidade
          {
            rx: 1.72,
            rz: 1.52,
            tubeRadius: 0.007,
            rotX: -0.52,
            rotY: 0.36,
            rotZ: 0.52,
            offsetX: 0.14,
            offsetY: 0.34,
            ringSpinSpeed: -0.045,
            opacityDark: 0.52,
            opacityLight: 0.45,
            satellites: [
              { radius: 0.068, phase: 1.15, speed: -0.44, glowScale: 0.48 },
              { radius: 0.036, phase: 4.35, speed: -0.44, glowScale: 0.3 },
            ],
          },
          // Órbita 3: Elipse externa suave cruzando a mão estendida e o horizonte superior
          {
            rx: 2.75,
            rz: 1.48,
            tubeRadius: 0.006,
            rotX: 0.68,
            rotY: 0.24,
            rotZ: 0.22,
            offsetX: -0.22,
            offsetY: 0.22,
            ringSpinSpeed: 0.032,
            opacityDark: 0.38,
            opacityLight: 0.34,
            satellites: [
              { radius: 0.056, phase: 2.4, speed: 0.27, glowScale: 0.44 },
              { radius: 0.034, phase: 5.2, speed: 0.27, glowScale: 0.28 },
            ],
          },
        ];

        const ringMaterials: Array<{
          mat: import("three").MeshBasicMaterial;
          spec: OrbitSpec;
        }> = [];
        const sphereMaterials: Array<{
          mat: import("three").MeshStandardMaterial;
          isPrimary: boolean;
        }> = [];
        const spriteMaterials: import("three").SpriteMaterial[] = [];

        const animatedOrbits: Array<{
          group: import("three").Group;
          spec: OrbitSpec;
          satellites: Array<{
            mesh: import("three").Mesh;
            glow: import("three").Sprite;
            phase: number;
            speed: number;
            isPrimary: boolean;
            baseGlowScale: number;
          }>;
        }> = [];

        const sharedSphereGeo = new THREE.SphereGeometry(1, 28, 28);

        for (const spec of orbitSpecs) {
          const orbitGroup = new THREE.Group();
          orbitGroup.position.set(spec.offsetX, spec.offsetY, 0);
          orbitGroup.rotation.set(spec.rotX, spec.rotY, spec.rotZ);

          // Curva 3D fechada com 96 pontos para anel perfeitamente suave
          const pts: import("three").Vector3[] = [];
          const segments = 96;
          for (let i = 0; i < segments; i++) {
            const theta = (i / segments) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(theta) * spec.rx, 0, Math.sin(theta) * spec.rz));
          }
          const curve = new THREE.CatmullRomCurve3(pts, true);
          const tubeGeo = new THREE.TubeGeometry(curve, 128, spec.tubeRadius, 8, true);
          const ringMat = new THREE.MeshBasicMaterial({
            color: 0xc299ff,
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
            const mat = new THREE.MeshStandardMaterial({
              color: sat.isPrimary ? 0xb588ff : 0xf4ebff,
              emissive: sat.isPrimary ? 0x5c2ec4 : 0xa774ff,
              emissiveIntensity: sat.isPrimary ? 0.65 : 1.15,
              roughness: sat.isPrimary ? 0.24 : 0.14,
              metalness: sat.isPrimary ? 0.38 : 0.18,
            });
            const mesh = new THREE.Mesh(sharedSphereGeo, mat);
            mesh.scale.setScalar(sat.radius);
            orbitGroup.add(mesh);
            sphereMaterials.push({ mat, isPrimary: Boolean(sat.isPrimary) });

            const spriteMat = new THREE.SpriteMaterial({
              map: glowTexture,
              color: sat.isPrimary ? 0xb788ff : 0xe5d4ff,
              transparent: true,
              opacity: sat.isPrimary ? 0.62 : 0.85,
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
              phase: sat.phase,
              speed: sat.speed,
              isPrimary: Boolean(sat.isPrimary),
              baseGlowScale: sat.glowScale,
            });
          }

          worldRoot.add(orbitGroup);
          animatedOrbits.push({ group: orbitGroup, spec, satellites: orbitSats });
        }

        // Sincroniza materiais com o tema ativo (Dark vs Light) sem recriar geometria
        const syncThemeColors = () => {
          const isDark = themeRef.current === "dark";
          ambientLight.intensity = isDark ? 0.92 : 1.25;
          keyLight.intensity = isDark ? 2.15 : 2.35;
          rimLight.color.setHex(isDark ? 0x9b66ff : 0x7c3aed);

          for (const { mat, spec } of ringMaterials) {
            mat.color.setHex(isDark ? 0xc8a2ff : 0x8547eb);
            mat.opacity = isDark ? spec.opacityDark : spec.opacityLight;
          }
          for (const { mat, isPrimary } of sphereMaterials) {
            if (isPrimary) {
              mat.color.setHex(isDark ? 0xa378f5 : 0x7042c9);
              mat.emissive.setHex(isDark ? 0x4b229e : 0x4d1fa8);
              mat.emissiveIntensity = isDark ? 0.65 : 0.42;
            } else {
              mat.color.setHex(isDark ? 0xf7efff : 0x8d52f5);
              mat.emissive.setHex(isDark ? 0xb585ff : 0x7a3ee3);
              mat.emissiveIntensity = isDark ? 1.2 : 0.65;
            }
          }
          for (const sm of spriteMaterials) {
            sm.color.setHex(isDark ? 0xcbb0ff : 0x8b5cf6);
            sm.opacity = isDark ? 0.72 : 0.34;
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

          // Calcula dimensões exatas da imagem hero em `object-cover`
          let imgW: number;
          let imgH: number;
          if (aspect >= HERO_ASPECT) {
            imgW = visW;
            imgH = imgW / HERO_ASPECT;
          } else {
            imgH = visH;
            imgW = imgH * HERO_ASPECT;
          }

          // Deve coincidir com `object-[34%_center] lg:object-center` no <picture> do hero!
          const objPosX = isMobile ? 0.34 : 0.5;
          const objPosY = 0.5;
          const imgLeft = -visW / 2 - (imgW - visW) * objPosX;
          const imgTop = visH / 2 + (imgH - visH) * objPosY;

          // Posiciona o plano oclusor exatamente sobre a imagem hero
          depthOccluder.scale.set(imgW, imgH, 1);
          depthOccluder.position.set(imgLeft + imgW / 2, imgTop - imgH / 2, 0);

          // Ancora o sistema orbital 3D no centro óptico do astronauta
          const astroWorldX = imgLeft + imgW * ASTRONAUT_CENTER_U;
          const astroWorldY = imgTop - imgH * ASTRONAUT_CENTER_V;
          worldRoot.position.set(astroWorldX, astroWorldY, 0);

          // Escala proporcional do conjunto orbital ao tamanho real renderizado do astronauta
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
        const primaryWorldPos = new THREE.Vector3();
        let lastAppliedTheme = themeRef.current;

        const updatePositions = (t: number) => {
          for (const orbit of animatedOrbits) {
            orbit.group.rotation.y = orbit.spec.rotY + Math.sin(t * orbit.spec.ringSpinSpeed) * 0.12;
            for (const sat of orbit.satellites) {
              const angle = sat.phase + t * sat.speed;
              const x = Math.cos(angle) * orbit.spec.rx;
              const z = Math.sin(angle) * orbit.spec.rz;
              const y = Math.sin(angle * 2) * 0.06;
              sat.mesh.position.set(x, y, z);
              sat.glow.position.set(x, y, z);

              // Pulsação sutil de brilho conforme aproxima/afasta no eixo Z
              const depthFactor = 0.85 + 0.25 * ((z + orbit.spec.rz) / (2 * orbit.spec.rz));
              const gs = sat.baseGlowScale * depthFactor;
              sat.glow.scale.set(gs, gs, 1);

              if (sat.isPrimary) {
                sat.mesh.getWorldPosition(primaryWorldPos);
              }
            }
          }
        };

        // Renderiza o primeiro frame imediatamente (garante composição correta inclusive com reduced-motion)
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
            cx="612"
            cy="426"
            rx="420"
            ry="152"
            transform="rotate(-17 612 426)"
            stroke="currentColor"
            className="text-[#8B5CF6] dark:text-[#C59EFF]"
            strokeOpacity="0.48"
            strokeWidth="1.8"
          />
          <ellipse
            cx="640"
            cy="355"
            rx="288"
            ry="236"
            transform="rotate(24 640 355)"
            stroke="currentColor"
            className="text-[#7C3AED] dark:text-[#B788FF]"
            strokeOpacity="0.34"
            strokeWidth="1.4"
          />
          <circle cx="936" cy="590" r="18" fill="#B788FF" fillOpacity="0.88" />
          <circle cx="242" cy="240" r="6" fill="#D5B8FF" fillOpacity="0.85" />
          <circle cx="870" cy="452" r="5" fill="#EDE0FF" fillOpacity="0.9" />
        </svg>
      )}
    </div>
  );
}
