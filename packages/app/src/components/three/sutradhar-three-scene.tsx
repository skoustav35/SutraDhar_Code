import { onCleanup, onMount, type Component } from "solid-js"
import * as THREE from "three"
import { buildWelcomeWorldById, type WelcomeWorldId } from "./sutradhar-handdrawn-worlds"

export type SutradharThreeVariant =
  | "welcome"
  | "empty-session"
  | "brainstorm"
  | "home-hub"
  | "memory-garden"
  | "analytics-loom"
  | "agentos-horizon"

export interface SutradharThreeSceneProps {
  variant: SutradharThreeVariant
  /** Optional specific world ID for the shuffling Welcome cinema. */
  worldId?: WelcomeWorldId
  class?: string
  /** Length of the primary choreographed motion cycle in seconds (defaults to 10s). */
  cycleSeconds?: number
  /** Optional externally driven normalized progress (0..1) so story acts stay 100% synced. */
  progress?: () => number
  /** Optional interactive pointer parallax (enabled by default). */
  interactive?: boolean
  /** Optional opacity multiplier for subtle ambient backdrops. */
  opacity?: number
}

function createSoftParticleTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null
  const canvas = document.createElement("canvas")
  canvas.width = 64
  canvas.height = 64
  const ctx = canvas.getContext("2d")
  if (!ctx) return null
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, "rgba(255, 255, 255, 1)")
  grad.addColorStop(0.28, "rgba(224, 242, 254, 0.85)")
  grad.addColorStop(0.62, "rgba(96, 165, 250, 0.28)")
  grad.addColorStop(1, "rgba(37, 99, 235, 0)")
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 64, 64)
  const texture = new THREE.CanvasTexture(canvas)
  texture.needsUpdate = true
  return texture
}

function createRibbonCurve(
  radius: number,
  turns: number,
  heightSpread: number,
  phaseOffset: number,
): THREE.CatmullRomCurve3 {
  const pts: THREE.Vector3[] = []
  const count = 64
  for (let i = 0; i <= count; i++) {
    const t = (i / count) * Math.PI * 2
    const r = radius * (1 + 0.16 * Math.sin(t * 3 + phaseOffset))
    const x = Math.cos(t * turns + phaseOffset) * r
    const y = Math.sin(t * 2 + phaseOffset) * heightSpread
    const z = Math.sin(t * turns + phaseOffset) * r * 0.72
    pts.push(new THREE.Vector3(x, y, z))
  }
  return new THREE.CatmullRomCurve3(pts, true)
}

function buildParticles(
  count: number,
  spreadX: number,
  spreadY: number,
  spreadZ: number,
  palette: number[],
  sprite: THREE.CanvasTexture | null,
  size: number,
  opacity: number,
) {
  const geometry = new THREE.BufferGeometry()
  const positions = new Float32Array(count * 3)
  const colors = new Float32Array(count * 3)
  const color = new THREE.Color()

  for (let i = 0; i < count; i++) {
    // Deterministic golden-angle distribution for elegant, non-clumpy layout
    const fi = i + 1
    const angle = fi * 2.399963229728653
    const radiusFactor = Math.sqrt(fi / count)
    positions[i * 3] = Math.cos(angle) * spreadX * radiusFactor
    positions[i * 3 + 1] = ((Math.sin(fi * 1.6180339) * 0.5 + (Math.cos(fi * 0.73) * 0.5)) * spreadY)
    positions[i * 3 + 2] = Math.sin(angle) * spreadZ * radiusFactor

    color.setHex(palette[i % palette.length]!)
    colors[i * 3] = color.r
    colors[i * 3 + 1] = color.g
    colors[i * 3 + 2] = color.b
  }

  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3))

  const material = new THREE.PointsMaterial({
    size,
    map: sprite ?? undefined,
    transparent: true,
    opacity,
    depthWrite: false,
    vertexColors: true,
    blending: THREE.NormalBlending,
    sizeAttenuation: true,
  })

  return new THREE.Points(geometry, material)
}

/**
 * GPU-accelerated Three.js ambient & hero scene engine for Sutradhar.
 * Features 10-second choreographed motion cycles, pointer parallax,
 * automatic visibility/intersection pausing, reduced-motion compliance,
 * and full WebGL resource disposal on unmount.
 */
export const SutradharThreeScene: Component<SutradharThreeSceneProps> = (props) => {
  let containerRef: HTMLDivElement | undefined

  onMount(() => {
    const container = containerRef
    if (!container || typeof window === "undefined") return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
        preserveDrawingBuffer: false,
      })
    } catch {
      return
    }

    const cycleSeconds = Math.max(4, props.cycleSeconds ?? 10)
    const interactive = props.interactive !== false
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false

    const initialWidth = Math.max(container.clientWidth || window.innerWidth, 1)
    const initialHeight = Math.max(container.clientHeight || window.innerHeight, 1)

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
    renderer.setSize(initialWidth, initialHeight, false)
    renderer.setClearColor(0x000000, 0)
    renderer.domElement.style.width = "100%"
    renderer.domElement.style.height = "100%"
    renderer.domElement.style.display = "block"
    renderer.domElement.style.pointerEvents = "none"
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(44, initialWidth / initialHeight, 0.1, 100)
    camera.position.set(0, 0, props.variant === "welcome" ? 7.4 : props.variant === "home-hub" ? 6.2 : 6.8)

    // Balanced porcelain-studio lighting
    const ambient = new THREE.AmbientLight(0xf0f7ff, 1.35)
    scene.add(ambient)

    const keyLight = new THREE.DirectionalLight(0x3b82f6, 1.8)
    keyLight.position.set(5, 6, 7)
    scene.add(keyLight)

    const rimLight = new THREE.DirectionalLight(0xf59e0b, 0.95)
    rimLight.position.set(-6, -3, 4)
    scene.add(rimLight)

    const fillLight = new THREE.PointLight(0x0ea5e9, 2.2, 22)
    fillLight.position.set(-3, 4, 5)
    scene.add(fillLight)

    const root = new THREE.Group()
    scene.add(root)

    const particleSprite = createSoftParticleTexture()
    const palette = [0x1d4ed8, 0x2563eb, 0x0284c7, 0x38bdf8, 0xd97706]

    // Scene builders by variant
    let animateVariant: (elapsed: number, phase: number) => void = () => {}

    if (props.variant === "welcome") {
      // Shuffling 4-World Hand-Drawn Sketchbook Cinema
      const handDrawnWorld = buildWelcomeWorldById(props.worldId ?? "islands", particleSprite)
      root.add(handDrawnWorld.group)

      animateVariant = (elapsed, phase) => {
        const storyProgress = props.progress ? props.progress() : phase
        handDrawnWorld.update(elapsed, storyProgress, camera)
        fillLight.position.x = Math.cos(storyProgress * Math.PI * 2) * 4.6
        fillLight.position.y = 2.6 + Math.sin(storyProgress * Math.PI * 2) * 1.8
      }
    } else if (props.variant === "memory-garden") {
      // Miniature hand-drawn memory-lantern tree & orbiting crystal insights (for Memory & RAG Studio)
      const garden = buildWelcomeWorldById("living-garden", particleSprite)
      garden.group.position.set(2.4, -0.35, -0.8)
      garden.group.scale.setScalar(0.68)
      root.add(garden.group)

      animateVariant = (elapsed, phase) => {
        // Keep fully bloomed (0.82..1.0 gentle breathing) so ambient header stays rich immediately
        const breath = 0.84 + Math.sin(phase * Math.PI * 2) * 0.08
        garden.update(elapsed, breath, camera)
        camera.position.set(0.2, 0.45, 7.6)
        camera.lookAt(1.1, 0.2, 0)
      }
    } else if (props.variant === "analytics-loom") {
      // Miniature Da Vinci clockwork loom gears & warp threads (for Global Token Analytics)
      const loom = buildWelcomeWorldById("clockwork-loom", particleSprite)
      loom.group.position.set(2.3, 0.0, -0.6)
      loom.group.scale.setScalar(0.66)
      root.add(loom.group)

      animateVariant = (elapsed, phase) => {
        const breath = 0.86 + Math.sin(phase * Math.PI * 2) * 0.06
        loom.update(elapsed, breath, camera)
        camera.position.set(0.0, 0.35, 7.5)
        camera.lookAt(1.0, 0.0, 0)
      }
    } else if (props.variant === "agentos-horizon") {
      // Miniature hand-drawn paper sea & lighthouse beacon (for Computer Use & IDE Empty State)
      const voyage = buildWelcomeWorldById("paper-voyage", particleSprite)
      voyage.group.position.set(1.4, -0.1, -0.5)
      voyage.group.scale.setScalar(0.72)
      root.add(voyage.group)

      animateVariant = (elapsed, phase) => {
        voyage.update(elapsed, 0.25 + phase * 0.65, camera)
        camera.position.set(0.2, 0.55, 7.4)
        camera.lookAt(0.75, -0.05, -0.2)
      }
    } else if (props.variant === "empty-session") {
      // Airy horizon silk threads + delicate drifting crystalline constellation
      const threadGroup = new THREE.Group()
      const threads: THREE.Mesh[] = []
      const specs = [
        { radius: 3.15, turns: 1, height: 0.75, phase: 0.4, color: 0x2563eb, opacity: 0.28 },
        { radius: 3.75, turns: 1, height: 1.05, phase: 2.6, color: 0x0ea5e9, opacity: 0.22 },
        { radius: 2.55, turns: 1, height: 0.55, phase: 4.8, color: 0xd97706, opacity: 0.22 },
      ]
      for (const spec of specs) {
        const curve = createRibbonCurve(spec.radius, spec.turns, spec.height, spec.phase)
        const geo = new THREE.TubeGeometry(curve, 128, 0.014, 8, true)
        const mat = new THREE.MeshBasicMaterial({
          color: spec.color,
          transparent: true,
          opacity: spec.opacity,
        })
        const mesh = new THREE.Mesh(geo, mat)
        threadGroup.add(mesh)
        threads.push(mesh)
      }
      threadGroup.position.y = 0.25
      root.add(threadGroup)

      const haloGeo = new THREE.TorusGeometry(2.1, 0.009, 10, 110)
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.17,
      })
      const halo = new THREE.Mesh(haloGeo, haloMat)
      halo.rotation.x = Math.PI * 0.38
      halo.position.y = 0.35
      root.add(halo)

      const stardust = buildParticles(150, 6.4, 3.6, 4.4, palette, particleSprite, 0.12, 0.5)
      root.add(stardust)

      animateVariant = (elapsed, phase) => {
        const wave = Math.sin(phase * Math.PI * 2)
        threadGroup.rotation.y = elapsed * 0.14
        threadGroup.rotation.x = 0.22 + wave * 0.12
        threads.forEach((m, i) => {
          m.rotation.z = elapsed * (0.05 + i * 0.025) * (i % 2 === 0 ? 1 : -1)
        })
        halo.rotation.z = elapsed * 0.12
        halo.scale.setScalar(1 + wave * 0.04)
        stardust.rotation.y = elapsed * 0.045
        stardust.position.y = wave * 0.14
      }
    } else if (props.variant === "brainstorm") {
      // Crystalline geodesic thought-orb + twin orbital meridians anchored cleanly to the right
      const orbGroup = new THREE.Group()
      orbGroup.position.set(2.35, 0.05, 0)

      const icoGeo = new THREE.IcosahedronGeometry(1.18, 1)
      const icoMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        wireframe: true,
        transparent: true,
        opacity: 0.26,
      })
      const ico = new THREE.Mesh(icoGeo, icoMat)
      orbGroup.add(ico)

      const coreGeo = new THREE.OctahedronGeometry(0.56, 0)
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x1d4ed8,
        emissiveIntensity: 0.28,
        roughness: 0.2,
        metalness: 0.45,
        transparent: true,
        opacity: 0.48,
      })
      const core = new THREE.Mesh(coreGeo, coreMat)
      orbGroup.add(core)

      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(1.62, 0.011, 10, 96),
        new THREE.MeshBasicMaterial({ color: 0x0284c7, transparent: true, opacity: 0.34 }),
      )
      ring1.rotation.x = Math.PI * 0.34
      orbGroup.add(ring1)

      const ring2 = new THREE.Mesh(
        new THREE.TorusGeometry(1.94, 0.009, 10, 96),
        new THREE.MeshBasicMaterial({ color: 0xd97706, transparent: true, opacity: 0.32 }),
      )
      ring2.rotation.x = -Math.PI * 0.26
      ring2.rotation.y = Math.PI * 0.3
      orbGroup.add(ring2)

      root.add(orbGroup)

      const thoughtNodes = buildParticles(110, 5.2, 2.2, 3.2, palette, particleSprite, 0.11, 0.46)
      thoughtNodes.position.x = 0.8
      root.add(thoughtNodes)

      animateVariant = (elapsed, phase) => {
        const wave = Math.sin(phase * Math.PI * 2)
        ico.rotation.y = elapsed * 0.24
        ico.rotation.x = elapsed * 0.12
        core.rotation.y = -elapsed * 0.38
        core.rotation.z = elapsed * 0.2
        core.scale.setScalar(0.95 + wave * 0.08)
        ring1.rotation.z = elapsed * 0.26
        ring2.rotation.z = -elapsed * 0.19
        orbGroup.position.y = 0.05 + wave * 0.14
        thoughtNodes.rotation.y = elapsed * 0.055
      }
    } else {
      // "home-hub": Harmonic woven silk wave-loom plane + ascending cobalt-gold particles
      const cols = 42
      const rows = 20
      const planeGeo = new THREE.PlaneGeometry(11.5, 4.6, cols, rows)
      const basePos = Float32Array.from(planeGeo.attributes.position.array as Float32Array)
      const planeMat = new THREE.MeshBasicMaterial({
        color: 0x2563eb,
        wireframe: true,
        transparent: true,
        opacity: 0.17,
      })
      const waveMesh = new THREE.Mesh(planeGeo, planeMat)
      waveMesh.rotation.x = -Math.PI * 0.33
      waveMesh.position.set(0.8, -0.35, -0.6)
      root.add(waveMesh)

      const accentCurve = createRibbonCurve(2.25, 1, 0.55, 1.2)
      const accentTube = new THREE.Mesh(
        new THREE.TubeGeometry(accentCurve, 100, 0.015, 8, true),
        new THREE.MeshBasicMaterial({ color: 0xd97706, transparent: true, opacity: 0.34 }),
      )
      accentTube.position.set(2.3, 0.15, 0)
      root.add(accentTube)

      const beacons = buildParticles(120, 5.8, 2.2, 3.0, palette, particleSprite, 0.11, 0.52)
      root.add(beacons)

      animateVariant = (elapsed, phase) => {
        const pos = planeGeo.attributes.position as THREE.BufferAttribute
        const arr = pos.array as Float32Array
        const t = phase * Math.PI * 2
        for (let i = 0; i < pos.count; i++) {
          const ix = i * 3
          const x = basePos[ix]!
          const y = basePos[ix + 1]!
          arr[ix + 2] =
            Math.sin(x * 0.65 + t) * 0.28 +
            Math.cos(y * 0.9 - t * 2) * 0.18
        }
        pos.needsUpdate = true
        accentTube.rotation.y = elapsed * 0.22
        accentTube.rotation.z = Math.sin(t) * 0.2
        beacons.rotation.y = elapsed * 0.05
      }
    }

    // Pointer parallax state
    let targetX = 0
    let targetY = 0
    let currentX = 0
    let currentY = 0

    const onPointerMove = (event: PointerEvent) => {
      if (!interactive) return
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return
      const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1
      targetX = Math.max(-1, Math.min(1, nx)) * 0.28
      targetY = Math.max(-1, Math.min(1, ny)) * 0.18
    }

    if (interactive) {
      window.addEventListener("pointermove", onPointerMove, { passive: true })
    }

    // Resize observer keeps aspect & buffer crisp
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      const w = Math.max(Math.floor(entry.contentRect.width), 1)
      const h = Math.max(Math.floor(entry.contentRect.height), 1)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
    })
    resizeObserver.observe(container)

    // Pause automatically when hidden or scrolled off-screen
    let isVisible = true
    let isTabVisible = !document.hidden
    let rafId = 0
    let disposed = false
    const startTime = performance.now()

    const renderFrame = (now: number) => {
      if (disposed) return
      const elapsed = (now - startTime) / 1000
      const phase = (elapsed % cycleSeconds) / cycleSeconds

      currentX += (targetX - currentX) * 0.06
      currentY += (targetY - currentY) * 0.06
      root.rotation.y = currentX
      root.rotation.x = currentY

      animateVariant(elapsed, phase)
      renderer.render(scene, camera)
    }

    const tick = (now: number) => {
      if (disposed || !isVisible || !isTabVisible) {
        rafId = 0
        return
      }
      renderFrame(now)
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const ensureRunning = () => {
      if (disposed || reducedMotion) return
      if (isVisible && isTabVisible && rafId === 0) {
        rafId = window.requestAnimationFrame(tick)
      }
    }

    const onVisibilityChange = () => {
      isTabVisible = !document.hidden
      if (!isTabVisible && rafId) {
        window.cancelAnimationFrame(rafId)
        rafId = 0
      } else {
        ensureRunning()
      }
    }
    document.addEventListener("visibilitychange", onVisibilityChange)

    let intersectionObserver: IntersectionObserver | undefined
    if (typeof IntersectionObserver !== "undefined") {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting)
          if (!isVisible && rafId) {
            window.cancelAnimationFrame(rafId)
            rafId = 0
          } else {
            ensureRunning()
          }
        },
        { threshold: 0.01 },
      )
      intersectionObserver.observe(container)
    }

    // Always draw the hero first frame immediately
    renderFrame(performance.now())
    ensureRunning()

    onCleanup(() => {
      disposed = true
      if (rafId) window.cancelAnimationFrame(rafId)
      if (interactive) window.removeEventListener("pointermove", onPointerMove)
      document.removeEventListener("visibilitychange", onVisibilityChange)
      resizeObserver.disconnect()
      intersectionObserver?.disconnect()

      scene.traverse((obj) => {
        if ("geometry" in obj && obj.geometry instanceof THREE.BufferGeometry) {
          obj.geometry.dispose()
        }
        if ("material" in obj && obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const mat of mats) {
            if (mat && typeof mat.dispose === "function") mat.dispose()
          }
        }
      })
      particleSprite?.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    })
  })

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      data-component="sutradhar-three-scene"
      data-variant={props.variant}
      class={props.class}
      style={{
        position: "absolute",
        inset: 0,
        "pointer-events": "none",
        overflow: "hidden",
        opacity: props.opacity ?? 1,
      }}
    />
  )
}
