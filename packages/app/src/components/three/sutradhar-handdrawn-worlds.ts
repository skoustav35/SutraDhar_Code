import * as THREE from "three"
import { buildSutradharHandDrawnWorld, type HandDrawnWorldController } from "./sutradhar-handdrawn-world"

export type WelcomeWorldId = "islands" | "clockwork-loom" | "paper-voyage" | "living-garden"

export interface WelcomeStoryAct {
  index: string
  chapter: string
  kicker: string
  headline: string
  message: string
  atMs: number
}

export interface WelcomeWorldMeta {
  id: WelcomeWorldId
  name: string
  badge: string
  sanskrit: string
  accentGradient: string
  acts: ReadonlyArray<WelcomeStoryAct>
}

export const WELCOME_WORLDS: ReadonlyArray<WelcomeWorldMeta> = [
  {
    id: "islands",
    name: "The Floating Artisan Islands",
    badge: "WORLD I · THE ARTISAN ARCHIPELAGO",
    sanskrit: "सूत्रधार",
    accentGradient: "linear-gradient(160deg, #fcfdff 0%, #f1f6fe 48%, #faf6ee 100%)",
    acts: [
      {
        index: "01",
        chapter: "The Blank Page",
        kicker: "ACT I · THE BLANK PAGE",
        headline: "Every universe begins as a single sketch.",
        message:
          "Before code, before frameworks, there is only your imagination — raw, boundless, waiting for a thread to hold it together.",
        atMs: 0,
      },
      {
        index: "02",
        chapter: "The Living Studio",
        kicker: "ACT II · THE LIVING STUDIO",
        headline: "Tools should move as an extension of your hands.",
        message:
          "Code, live browser, native desktop, and craft woven into one serene studio — so your creative momentum never shatters.",
        atMs: 3000,
      },
      {
        index: "03",
        chapter: "The Evolving Mind",
        kicker: "ACT III · THE EVOLVING MIND",
        headline: "A companion that remembers, learns, and grows with you.",
        message:
          "Sutradhar recalls your threads, turns every misstep into wisdom, and upgrades itself beside your highest ambition.",
        atMs: 6000,
      },
      {
        index: "04",
        chapter: "Holder of the Thread",
        kicker: "ACT IV · सूत्रधार — HOLDER OF THE THREAD",
        headline: "You are the Sutradhar. Weave what only you can build.",
        message: "Hold the vision. Let Sutradhar carry the weight — and bring your boldest worlds to life.",
        atMs: 9000,
      },
    ],
  },
  {
    id: "clockwork-loom",
    name: "The Celestial Clockwork Loom",
    badge: "WORLD II · ARCHITECTURE OF CLARITY",
    sanskrit: "सृजन",
    accentGradient: "linear-gradient(160deg, #fafcff 0%, #eef4ff 48%, #f7f4ec 100%)",
    acts: [
      {
        index: "01",
        chapter: "Chaos Unraveled",
        kicker: "ACT I · CHAOS UNRAVELED",
        headline: "Complexity is only architecture waiting for a clearer lens.",
        message:
          "Great builders don't drown in noise. They find the hidden geometry that turns tangled systems into effortless elegance.",
        atMs: 0,
      },
      {
        index: "02",
        chapter: "Conducting Craft",
        kicker: "ACT II · CONDUCTING CRAFT",
        headline: "Engineering should feel like conducting music, not fighting tools.",
        message:
          "Every tab, diff, browser inspection, and terminal command clicks into rhythm — calibrated around the speed of thought.",
        atMs: 3000,
      },
      {
        index: "03",
        chapter: "Every Thread Linked",
        kicker: "ACT III · EVERY THREAD LINKED",
        headline: "When your workspace thinks as one, impossible scope becomes simple.",
        message:
          "Deep code graphs, dual-window orchestration, and cross-chat intelligence interlock like Swiss clockwork behind your ideas.",
        atMs: 6000,
      },
      {
        index: "04",
        chapter: "The Master Loom",
        kicker: "ACT IV · सृजन — BUILD WHAT ENDURES",
        headline: "Don't merely write lines of code. Architect worlds that endure.",
        message: "Step into the loom. Turn clarity into craft — and build something people remember.",
        atMs: 9000,
      },
    ],
  },
  {
    id: "paper-voyage",
    name: "The Paper Sea & Lighthouse",
    badge: "WORLD III · UNCHARTED HORIZONS",
    sanskrit: "यात्रा",
    accentGradient: "linear-gradient(160deg, #f7fbff 0%, #eaf4fe 50%, #fbf7ef 100%)",
    acts: [
      {
        index: "01",
        chapter: "Leave Safe Shores",
        kicker: "ACT I · BEYOND FAMILIAR SHORES",
        headline: "Every breakthrough begins the moment you sail past the obvious.",
        message:
          "The projects that change your life rarely sit in your comfort zone. Curiosity is the wind; courage is the sail.",
        atMs: 0,
      },
      {
        index: "02",
        chapter: "Light in the Fog",
        kicker: "ACT II · GUIDED THROUGH FOG",
        headline: "You don't need every answer before setting sail.",
        message:
          "A steady lighthouse keeps your bearings true through unfamiliar codebases, deep bugs, and ambitious zero-to-one bets.",
        atMs: 3000,
      },
      {
        index: "03",
        chapter: "Relentless Velocity",
        kicker: "ACT III · RELENTLESS VELOCITY",
        headline: "Turn restless curiosity into working reality before inspiration fades.",
        message:
          "Draft, inspect live, verify, and ship in one unbroken voyage — with an autonomous co-captain watching every horizon.",
        atMs: 6000,
      },
      {
        index: "04",
        chapter: "Chart Your Course",
        kicker: "ACT IV · यात्रा — THE OPEN SEA",
        headline: "The horizon is wide open. Chart a course only you can dream.",
        message: "Raise the sails with Sutradhar — your next great creation awaits just ahead.",
        atMs: 9000,
      },
    ],
  },
  {
    id: "living-garden",
    name: "The Origami Tree of Knowledge",
    badge: "WORLD IV · COMPOUNDING WISDOM",
    sanskrit: "प्रज्ञा",
    accentGradient: "linear-gradient(160deg, #fbfdff 0%, #f1f7f9 48%, #fdf8ee 100%)",
    acts: [
      {
        index: "01",
        chapter: "Plant the Seed",
        kicker: "ACT I · PLANTING THE SEED",
        headline: "Small, deliberate acts of craft compound into extraordinary mastery.",
        message:
          "Every question asked, every blueprint sketched, and every detail polished takes root in the work you leave behind.",
        atMs: 0,
      },
      {
        index: "02",
        chapter: "Roots of Memory",
        kicker: "ACT II · ROOTS OF MEMORY",
        headline: "What you build today strengthens everything you build tomorrow.",
        message:
          "Your preferences, taste, and past breakthroughs stay alive locally — forming living roots beneath every new session.",
        atMs: 3000,
      },
      {
        index: "03",
        chapter: "Wisdom From Missteps",
        kicker: "ACT III · SELF-UPGRADING CRAFT",
        headline: "Every mistake becomes a permanent upgrade to your studio.",
        message:
          "Sutradhar reflects, records lessons, and sharpens its judgment alongside you — growing wiser with every single turn.",
        atMs: 6000,
      },
      {
        index: "04",
        chapter: "Grow Without Limits",
        kicker: "ACT IV · प्रज्ञा — LIVING MASTERY",
        headline: "Cultivate your boldest ideas into living works of art.",
        message: "The garden is awake. Step in and grow something remarkable with Sutradhar.",
        atMs: 9000,
      },
    ],
  },
]

const LAST_WORLD_KEY = "sutradhar:welcome:world-idx:v1"

/** Picks the next world in shuffled rotation so the user always sees a fresh 3D world when welcomed again. */
export function pickNextWelcomeWorld(currentId?: WelcomeWorldId): WelcomeWorldMeta {
  try {
    if (typeof window !== "undefined") {
      if (currentId) {
        const curIdx = WELCOME_WORLDS.findIndex((w) => w.id === currentId)
        const nextIdx = (curIdx + 1) % WELCOME_WORLDS.length
        window.localStorage.setItem(LAST_WORLD_KEY, String(nextIdx))
        return WELCOME_WORLDS[nextIdx]!
      }
      const stored = Number(window.localStorage.getItem(LAST_WORLD_KEY))
      const nextIdx = Number.isFinite(stored) && stored >= 0 ? (stored + 1) % WELCOME_WORLDS.length : 0
      window.localStorage.setItem(LAST_WORLD_KEY, String(nextIdx))
      return WELCOME_WORLDS[nextIdx]!
    }
  } catch {
    // ignore storage restrictions
  }
  return WELCOME_WORLDS[0]!
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function makeInkLine(
  points: THREE.Vector3[],
  color: number,
  echoColor: number,
  opacity = 0.8,
  jitter = 0.02,
  seed = 1,
) {
  const group = new THREE.Group()
  const j = (mult: number, s: number) =>
    points.map(
      (p, i) =>
        new THREE.Vector3(
          p.x + (hash(s + i * 3.1) - 0.5) * jitter * mult,
          p.y + (hash(s + i * 5.7 + 17) - 0.5) * jitter * mult,
          p.z + (hash(s + i * 7.3 + 31) - 0.5) * jitter * mult,
        ),
    )
  const p1 = j(1, seed)
  const primary = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(p1),
    new THREE.LineBasicMaterial({ color, transparent: true, opacity }),
  )
  const echo = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(j(1.8, seed + 91)),
    new THREE.LineBasicMaterial({ color: echoColor, transparent: true, opacity: opacity * 0.36 }),
  )
  group.add(primary, echo)
  return { group, primary, echo, totalVerts: p1.length }
}

function makeSketchMesh(
  geometry: THREE.BufferGeometry,
  fillColor: number,
  inkColor = 0x1e3a8a,
  fillOpacity = 0.9,
  inkOpacity = 0.78,
) {
  const group = new THREE.Group()
  group.add(
    new THREE.Mesh(
      geometry,
      new THREE.MeshLambertMaterial({
        color: fillColor,
        transparent: true,
        opacity: fillOpacity,
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    ),
  )
  const edges = new THREE.EdgesGeometry(geometry, 14)
  group.add(
    new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: inkColor, transparent: true, opacity: inkOpacity }),
    ),
  )
  const echo = new THREE.LineSegments(
    edges.clone(),
    new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: inkOpacity * 0.25 }),
  )
  echo.position.set(0.012, 0.012, 0.012)
  group.add(echo)
  return group
}

function makeSparks(count: number, sprite: THREE.CanvasTexture | null, palette: number[], spread = 6.6) {
  const geo = new THREE.BufferGeometry()
  const pos = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const c = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const fi = i + 1
    const a = fi * 2.399963229728653
    const r = Math.sqrt(fi / count)
    pos[i * 3] = Math.cos(a) * spread * r
    pos[i * 3 + 1] = (hash(fi * 4.3) - 0.45) * 4.8
    pos[i * 3 + 2] = Math.sin(a) * (spread * 0.82) * r
    c.setHex(palette[i % palette.length]!)
    col[i * 3] = c.r
    col[i * 3 + 1] = c.g
    col[i * 3 + 2] = c.b
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3))
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 0.13,
      map: sprite ?? undefined,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      vertexColors: true,
      sizeAttenuation: true,
    }),
  )
}

/** WORLD 2: Hand-Drawn Celestial Clockwork Loom (notched Da Vinci gears, crystal spindle, weaving warp/weft threads) */
function buildClockworkLoomWorld(sprite: THREE.CanvasTexture | null): HandDrawnWorldController {
  const group = new THREE.Group()

  const makeSketchGear = (radius: number, teeth: number, color: number, echoColor: number, seed: number) => {
    const pts: THREE.Vector3[] = []
    const steps = teeth * 4
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2
      const mod = i % 4
      const r = mod === 1 || mod === 2 ? radius + 0.14 : radius
      pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0))
    }
    const g = new THREE.Group()
    g.add(makeInkLine(pts, color, echoColor, 0.72, 0.015, seed).group)

    const innerPts: THREE.Vector3[] = []
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2
      innerPts.push(new THREE.Vector3(Math.cos(a) * (radius * 0.72), Math.sin(a) * (radius * 0.72), 0))
    }
    g.add(makeInkLine(innerPts, color, echoColor, 0.45, 0.012, seed + 19).group)

    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2
      g.add(
        makeInkLine(
          [
            new THREE.Vector3(Math.cos(a) * (radius * 0.18), Math.sin(a) * (radius * 0.18), 0),
            new THREE.Vector3(Math.cos(a) * (radius * 0.72), Math.sin(a) * (radius * 0.72), 0),
          ],
          color,
          echoColor,
          0.38,
          0.01,
          seed + 40 + s,
        ).group,
      )
    }
    return g
  }

  // Interlocking celestial gears
  const gearMain = makeSketchGear(2.15, 24, 0x1d4ed8, 0x60a5fa, 11)
  gearMain.rotation.x = Math.PI * 0.28
  const gearGold = makeSketchGear(1.48, 16, 0xd97706, 0xfbbf24, 22)
  gearGold.position.set(1.95, 0.65, -0.45)
  gearGold.rotation.x = -Math.PI * 0.22
  gearGold.rotation.y = Math.PI * 0.18
  const gearLeft = makeSketchGear(1.32, 14, 0x0284c7, 0x93c5fd, 33)
  gearLeft.position.set(-2.05, -0.55, -0.35)
  gearLeft.rotation.x = Math.PI * 0.34
  gearLeft.rotation.y = -Math.PI * 0.22
  const gearHalo = makeSketchGear(3.05, 32, 0x1e40af, 0x93c5fd, 44)
  gearHalo.rotation.x = Math.PI * 0.44
  gearHalo.position.y = -0.25
  group.add(gearMain, gearGold, gearLeft, gearHalo)

  // Central Hand-Drawn Crystal Spindle / Hourglass Prism
  const spindle = new THREE.Group()
  const upperCone = makeSketchMesh(new THREE.OctahedronGeometry(0.74, 0), 0xf8fbff, 0x1d4ed8, 0.92, 0.85)
  upperCone.scale.set(0.86, 1.38, 0.86)
  spindle.add(upperCone)
  const coreDiamond = makeSketchMesh(new THREE.OctahedronGeometry(0.38, 0), 0xfef3c7, 0xd97706, 0.95, 0.92)
  spindle.add(coreDiamond)
  group.add(spindle)

  // 6 Progressive Loom Warp & Weft Silk Filaments drawing live
  const loomCurves: Array<{
    primary: THREE.Line
    echo: THREE.Line
    totalVerts: number
    startAt: number
    endAt: number
  }> = []
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const pts: THREE.Vector3[] = []
    for (let s = 0; s <= 40; s++) {
      const u = s / 40
      const theta = a + u * Math.PI * 1.9
      const rad = 0.55 + Math.sin(u * Math.PI) * 2.75
      pts.push(new THREE.Vector3(Math.cos(theta) * rad, (u - 0.5) * 3.4, Math.sin(theta) * rad * 0.72))
    }
    const line = makeInkLine(
      pts,
      i % 2 === 0 ? 0x2563eb : 0xd97706,
      i % 2 === 0 ? 0x38bdf8 : 0xfbbf24,
      0.78,
      0.016,
      500 + i * 17,
    )
    line.primary.geometry.setDrawRange(0, 0)
    line.echo.geometry.setDrawRange(0, 0)
    group.add(line.group)
    loomCurves.push({ ...line, startAt: i * 0.08, endAt: 0.38 + i * 0.09 })
  }

  // Orbiting sketched planetary polyhedra
  const satellites = Array.from({ length: 6 }, (_, i) => {
    const mesh = makeSketchMesh(
      i % 2 === 0 ? new THREE.IcosahedronGeometry(0.16, 0) : new THREE.TetrahedronGeometry(0.19, 0),
      i % 2 === 0 ? 0xe0f2fe : 0xfef3c7,
      i % 2 === 0 ? 0x0284c7 : 0xd97706,
      0.94,
      0.86,
    )
    group.add(mesh)
    return { mesh, radius: 2.35 + (i % 3) * 0.65, speed: 0.34 + i * 0.06, phase: (i / 6) * Math.PI * 2 }
  })

  const sparks = makeSparks(250, sprite, [0x1d4ed8, 0x0284c7, 0xd97706, 0x60a5fa])
  group.add(sparks)

  return {
    group,
    update: (elapsed, p, camera) => {
      const emerge = smoothstep(0.0, 0.3, p)
      const outerBloom = smoothstep(0.22, 0.6, p)

      spindle.scale.setScalar(0.55 + 0.45 * emerge)
      upperCone.rotation.y = elapsed * 0.42
      coreDiamond.rotation.y = -elapsed * 0.9
      coreDiamond.rotation.x = Math.sin(elapsed * 0.8) * 0.35

      gearMain.scale.setScalar(0.3 + 0.7 * emerge)
      gearMain.rotation.z = elapsed * 0.32
      gearGold.scale.setScalar(0.01 + 0.99 * outerBloom)
      gearGold.rotation.z = -elapsed * 0.48
      gearLeft.scale.setScalar(0.01 + 0.99 * outerBloom)
      gearLeft.rotation.z = elapsed * 0.54
      gearHalo.scale.setScalar(0.15 + 0.85 * outerBloom)
      gearHalo.rotation.z = -elapsed * 0.16

      for (const c of loomCurves) {
        const t = smoothstep(c.startAt, c.endAt, p)
        const n = Math.floor(c.totalVerts * t)
        c.primary.geometry.setDrawRange(0, n)
        c.echo.geometry.setDrawRange(0, n)
      }

      satellites.forEach((s, i) => {
        const ang = elapsed * s.speed + s.phase
        s.mesh.position.set(
          Math.cos(ang) * s.radius,
          Math.sin(ang * 1.5 + i) * 0.85,
          Math.sin(ang) * s.radius * 0.68,
        )
        s.mesh.rotation.y = elapsed * 0.8
        s.mesh.rotation.x = elapsed * 0.45
        s.mesh.scale.setScalar(0.01 + 0.99 * outerBloom)
      })

      sparks.rotation.y = elapsed * 0.07
      const camAng = -0.38 + p * 0.76
      camera.position.set(Math.sin(camAng) * 7.8, 0.55 + Math.sin(p * Math.PI) * 0.9, Math.cos(camAng) * 7.8)
      camera.lookAt(0, 0.05, 0)
    },
  }
}

/** WORLD 3: Hand-Drawn Origami Paper Sea, Sailing Ship & Coastal Lighthouse */
function buildPaperVoyageWorld(sprite: THREE.CanvasTexture | null): HandDrawnWorldController {
  const group = new THREE.Group()

  // Animated hand-sketched watercolor wave sea
  const seaGeo = new THREE.PlaneGeometry(15, 11, 34, 24)
  const baseSea = Float32Array.from(seaGeo.attributes.position.array as Float32Array)
  const seaFill = new THREE.Mesh(
    seaGeo,
    new THREE.MeshLambertMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.68,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    }),
  )
  const seaWire = new THREE.Mesh(
    seaGeo,
    new THREE.MeshBasicMaterial({ color: 0x2563eb, wireframe: true, transparent: true, opacity: 0.24 }),
  )
  const seaGroup = new THREE.Group()
  seaGroup.add(seaFill, seaWire)
  seaGroup.rotation.x = -Math.PI * 0.46
  seaGroup.position.set(0, -1.35, -0.4)
  group.add(seaGroup)

  // Hand-Folded 3D Origami Sailboat gliding across the sea
  const boat = new THREE.Group()
  const hullGeo = new THREE.CylinderGeometry(0.42, 0.2, 0.24, 5)
  hullGeo.scale(1.9, 1, 0.65)
  boat.add(makeSketchMesh(hullGeo, 0xffffff, 0x1e3a8a, 0.96, 0.88))

  const mast = makeInkLine(
    [new THREE.Vector3(0, 0.08, 0), new THREE.Vector3(0, 1.32, 0)],
    0x1e3a8a,
    0xd97706,
    0.9,
    0.008,
    71,
  )
  boat.add(mast.group)

  const sailGeo = new THREE.BufferGeometry()
  sailGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(
      new Float32Array([
        0, 1.28, 0,
        0.72, 0.24, 0.06,
        -0.06, 0.24, 0,
        0, 1.2, 0,
        -0.52, 0.32, -0.04,
        -0.06, 0.28, 0,
      ]),
      3,
    ),
  )
  sailGeo.computeVertexNormals()
  boat.add(
    new THREE.Mesh(
      sailGeo,
      new THREE.MeshLambertMaterial({ color: 0xfffbeb, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }),
    ),
  )
  boat.add(
    makeInkLine(
      [
        new THREE.Vector3(0, 1.28, 0),
        new THREE.Vector3(0.72, 0.24, 0.06),
        new THREE.Vector3(-0.06, 0.24, 0),
        new THREE.Vector3(0, 1.28, 0),
      ],
      0x1d4ed8,
      0xd97706,
      0.88,
      0.01,
      72,
    ).group,
  )
  group.add(boat)

  // Progressive golden wake trail behind the boat
  const wakePts: THREE.Vector3[] = []
  for (let i = 0; i <= 72; i++) {
    const u = i / 72
    wakePts.push(new THREE.Vector3(-3.8 + u * 5.4, -1.24 + Math.sin(u * Math.PI * 3) * 0.08, 0.9 - u * 0.7))
  }
  const wake = makeInkLine(wakePts, 0xd97706, 0x38bdf8, 0.85, 0.015, 73)
  wake.primary.geometry.setDrawRange(0, 0)
  wake.echo.geometry.setDrawRange(0, 0)
  group.add(wake.group)

  // Hand-Drawn Coastal Headland & Lighthouse on the right horizon
  const headland = new THREE.Group()
  headland.position.set(2.9, -1.25, -1.25)
  const cliff = makeSketchMesh(new THREE.ConeGeometry(1.15, 1.2, 7), 0xf1f5f9, 0x1e40af, 0.94, 0.76)
  cliff.position.y = 0.2
  headland.add(cliff)
  const tower = makeSketchMesh(new THREE.CylinderGeometry(0.18, 0.28, 1.65, 8), 0xffffff, 0x1e3a8a, 0.96, 0.86)
  tower.position.y = 1.4
  headland.add(tower)
  const cap = makeSketchMesh(new THREE.ConeGeometry(0.24, 0.34, 8), 0xbfdbfe, 0x1d4ed8, 0.95, 0.88)
  cap.position.y = 2.48
  headland.add(cap)

  // Sweeping warm golden lighthouse beam
  const beamPivot = new THREE.Group()
  beamPivot.position.y = 2.25
  const beamGeo = new THREE.ConeGeometry(0.95, 4.4, 14, 1, true)
  beamGeo.rotateZ(Math.PI / 2)
  beamGeo.translate(-2.2, 0, 0)
  const beamMesh = new THREE.Mesh(
    beamGeo,
    new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  beamPivot.add(beamMesh)
  headland.add(beamPivot)
  group.add(headland)

  // Hand-drawn Sketchbook Moon & Starry Horizon Arc
  const moonPts: THREE.Vector3[] = []
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI * 2
    moonPts.push(new THREE.Vector3(-2.6 + Math.cos(a) * 0.68, 2.05 + Math.sin(a) * 0.68, -2.8))
  }
  const moonHalo = makeInkLine(moonPts, 0xd97706, 0x60a5fa, 0.72, 0.018, 84)
  group.add(moonHalo.group)

  const sparks = makeSparks(220, sprite, [0x2563eb, 0x0ea5e9, 0xd97706, 0xfbbf24])
  group.add(sparks)

  return {
    group,
    update: (elapsed, p, camera) => {
      const pos = seaGeo.attributes.position as THREE.BufferAttribute
      const arr = pos.array as Float32Array
      for (let i = 0; i < pos.count; i++) {
        const ix = i * 3
        const x = baseSea[ix]!
        const y = baseSea[ix + 1]!
        arr[ix + 2] = Math.sin(x * 0.55 + elapsed * 1.45) * 0.22 + Math.cos(y * 0.7 - elapsed * 1.1) * 0.14
      }
      pos.needsUpdate = true

      // Sailboat glides smoothly toward the lighthouse beacon
      const sailT = smoothstep(0.0, 0.92, p)
      boat.position.set(-3.4 + sailT * 4.9, -1.16 + Math.sin(elapsed * 2.0) * 0.08, 0.85 - sailT * 0.65)
      boat.rotation.z = Math.sin(elapsed * 1.7) * 0.09
      boat.rotation.y = 0.22 + Math.sin(elapsed * 0.6) * 0.06

      const wakeCount = Math.floor(wake.totalVerts * sailT)
      wake.primary.geometry.setDrawRange(0, wakeCount)
      wake.echo.geometry.setDrawRange(0, wakeCount)

      const lighthouseRise = smoothstep(0.12, 0.45, p)
      headland.position.y = -1.25 - 1.4 * (1 - lighthouseRise)
      beamPivot.rotation.y = Math.sin(elapsed * 0.65) * 0.85

      sparks.rotation.y = elapsed * 0.045
      const camX = -0.9 + p * 1.8
      camera.position.set(camX, 0.75 + Math.sin(p * Math.PI) * 0.55, 7.6 - p * 0.5)
      camera.lookAt(0.2, -0.1, -0.3)
    },
  }
}

/** WORLD 4: Hand-Drawn Origami Tree of Knowledge & Ascending Memory Petals */
function buildLivingGardenWorld(sprite: THREE.CanvasTexture | null): HandDrawnWorldController {
  const group = new THREE.Group()

  // Stepped origami garden sanctuary plinth
  const plinth1 = makeSketchMesh(new THREE.CylinderGeometry(2.15, 2.35, 0.24, 9), 0xf8fbff, 0x1e3a8a, 0.94, 0.72)
  plinth1.position.y = -1.55
  const plinth2 = makeSketchMesh(new THREE.CylinderGeometry(1.42, 1.56, 0.22, 8), 0xfffbeb, 0xd97706, 0.95, 0.76)
  plinth2.position.y = -1.32
  group.add(plinth1, plinth2)

  // Progressive Hand-Drawn Sacred Tree Trunk & Branching Boughs
  const branches: Array<{ primary: THREE.Line; echo: THREE.Line; totalVerts: number; startAt: number; endAt: number }> =
    []

  const addBranch = (pts: THREE.Vector3[], color: number, startAt: number, endAt: number, seed: number) => {
    const curve = new THREE.CatmullRomCurve3(pts)
    const built = makeInkLine(curve.getPoints(48), color, 0xd97706, 0.86, 0.018, seed)
    built.primary.geometry.setDrawRange(0, 0)
    built.echo.geometry.setDrawRange(0, 0)
    group.add(built.group)
    branches.push({ ...built, startAt, endAt })
  }

  // Main sweeping calligraphic trunk
  addBranch(
    [
      new THREE.Vector3(0, -1.25, 0),
      new THREE.Vector3(-0.14, -0.4, 0.08),
      new THREE.Vector3(0.08, 0.45, -0.05),
      new THREE.Vector3(0.02, 1.25, 0.04),
    ],
    0x1e3a8a,
    0.0,
    0.26,
    901,
  )

  const boughTargets = [
    { x: -1.65, y: 1.55, z: 0.45, color: 0x1d4ed8 },
    { x: 1.72, y: 1.48, z: -0.38, color: 0x0284c7 },
    { x: -1.15, y: 2.05, z: -0.92, color: 0x1e40af },
    { x: 1.18, y: 2.15, z: 0.86, color: 0xd97706 },
    { x: 0.05, y: 2.45, z: 0.12, color: 0x2563eb },
    { x: -1.95, y: 0.78, z: -0.35, color: 0x0284c7 },
    { x: 1.92, y: 0.82, z: 0.42, color: 0x1d4ed8 },
  ]
  boughTargets.forEach((t, idx) => {
    addBranch(
      [
        new THREE.Vector3(0, 0.15 + (idx % 3) * 0.25, 0),
        new THREE.Vector3(t.x * 0.45, t.y * 0.65, t.z * 0.45),
        new THREE.Vector3(t.x, t.y, t.z),
      ],
      t.color,
      0.16 + idx * 0.05,
      0.48 + idx * 0.05,
      910 + idx * 13,
    )
  })

  // Folded origami paper blossom clusters blooming at branch tips
  const blossoms = boughTargets.map((t, idx) => {
    const cluster = new THREE.Group()
    cluster.position.set(t.x, t.y, t.z)
    const mainBloom = makeSketchMesh(
      new THREE.IcosahedronGeometry(0.46 + (idx % 2) * 0.12, 0),
      idx % 2 === 0 ? 0xe0f2fe : 0xfef3c7,
      idx % 2 === 0 ? 0x1d4ed8 : 0xd97706,
      0.84,
      0.74,
    )
    const accentBloom = makeSketchMesh(
      new THREE.OctahedronGeometry(0.24, 0),
      0xffffff,
      0x0284c7,
      0.92,
      0.78,
    )
    accentBloom.position.set(0.28, 0.18, 0.15)
    cluster.add(mainBloom, accentBloom)
    group.add(cluster)
    return { cluster, appearAt: 0.34 + idx * 0.06 }
  })

  // Rising sunlit sketchbook sun-ring behind the tree
  const sunPts: THREE.Vector3[] = []
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2
    sunPts.push(new THREE.Vector3(Math.cos(a) * 1.95, 0.65 + Math.sin(a) * 1.95, -2.4))
  }
  const sunRing = makeInkLine(sunPts, 0xd97706, 0xfbbf24, 0.56, 0.022, 999)
  group.add(sunRing.group)

  // Floating origami stepping stones around the sanctuary
  const stones = Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * Math.PI * 2 + 0.4
    const stone = makeSketchMesh(new THREE.CylinderGeometry(0.32, 0.24, 0.14, 6), 0xf8fbff, 0x1e40af, 0.9, 0.72)
    stone.position.set(Math.cos(a) * 3.15, -0.9 + (i % 2) * 0.35, Math.sin(a) * 2.2)
    group.add(stone)
    return { stone, baseY: stone.position.y, phase: i * 1.3 }
  })

  const petals = makeSparks(260, sprite, [0xd97706, 0xf59e0b, 0x2563eb, 0x38bdf8])
  group.add(petals)

  return {
    group,
    update: (elapsed, p, camera) => {
      const baseRise = smoothstep(0.0, 0.24, p)
      plinth1.scale.setScalar(0.5 + 0.5 * baseRise)
      plinth2.scale.setScalar(0.4 + 0.6 * baseRise)

      for (const b of branches) {
        const t = smoothstep(b.startAt, b.endAt, p)
        const n = Math.floor(b.totalVerts * t)
        b.primary.geometry.setDrawRange(0, n)
        b.echo.geometry.setDrawRange(0, n)
      }

      blossoms.forEach((b, idx) => {
        const s = smoothstep(b.appearAt, b.appearAt + 0.22, p)
        b.cluster.scale.setScalar(0.001 + 0.999 * s)
        b.cluster.rotation.y = elapsed * (0.18 + (idx % 3) * 0.05)
      })

      sunRing.group.scale.setScalar(0.4 + 0.6 * smoothstep(0.25, 0.75, p))
      sunRing.group.rotation.z = elapsed * 0.08

      stones.forEach((st) => {
        st.stone.position.y = st.baseY + Math.sin(elapsed * 0.9 + st.phase) * 0.12
      })

      petals.rotation.y = elapsed * 0.06
      petals.position.y = Math.sin(elapsed * 0.5) * 0.18

      const camAng = -0.34 + p * 0.68
      camera.position.set(Math.sin(camAng) * 8.1, 0.65 + smoothstep(0.2, 0.85, p) * 0.8, Math.cos(camAng) * 8.1)
      camera.lookAt(0, 0.38, 0)
    },
  }
}

export function buildWelcomeWorldById(
  worldId: WelcomeWorldId,
  sprite: THREE.CanvasTexture | null,
): HandDrawnWorldController {
  if (worldId === "clockwork-loom") return buildClockworkLoomWorld(sprite)
  if (worldId === "paper-voyage") return buildPaperVoyageWorld(sprite)
  if (worldId === "living-garden") return buildLivingGardenWorld(sprite)
  return buildSutradharHandDrawnWorld(sprite)
}
