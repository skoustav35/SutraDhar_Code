import * as THREE from "three"

export interface HandDrawnWorldController {
  group: THREE.Group
  update: (elapsed: number, normalizedProgress: number, camera: THREE.PerspectiveCamera) => void
}

/** Deterministic pseudo-random helper so hand-drawn ink wobble looks organic & stable. */
function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

/** Subdivides a polyline and adds subtle fountain-pen organic jitter. */
function jitterPolyline(points: THREE.Vector3[], jitterAmount: number, seed: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!
    const jx = (hash(seed + i * 3.1) - 0.5) * jitterAmount
    const jy = (hash(seed + i * 5.7 + 19) - 0.5) * jitterAmount
    const jz = (hash(seed + i * 7.3 + 41) - 0.5) * jitterAmount
    out.push(new THREE.Vector3(p.x + jx, p.y + jy, p.z + jz))
  }
  return out
}

/** Creates a double-pass artisan ink stroke (primary cobalt/indigo ink + delicate echo stroke). */
function createDoubleInkLine(
  points: THREE.Vector3[],
  options: {
    color: number
    echoColor?: number
    opacity?: number
    echoOpacity?: number
    jitter?: number
    seed?: number
  },
): { group: THREE.Group; primary: THREE.Line; echo: THREE.Line; totalVerts: number } {
  const group = new THREE.Group()
  const seed = options.seed ?? 1
  const jitter = options.jitter ?? 0.022

  const pts1 = jitterPolyline(points, jitter, seed)
  const geo1 = new THREE.BufferGeometry().setFromPoints(pts1)
  const mat1 = new THREE.LineBasicMaterial({
    color: options.color,
    transparent: true,
    opacity: options.opacity ?? 0.82,
  })
  const primary = new THREE.Line(geo1, mat1)
  group.add(primary)

  const pts2 = jitterPolyline(points, jitter * 1.85, seed + 137)
  const geo2 = new THREE.BufferGeometry().setFromPoints(pts2)
  const mat2 = new THREE.LineBasicMaterial({
    color: options.echoColor ?? 0x60a5fa,
    transparent: true,
    opacity: options.echoOpacity ?? 0.34,
  })
  const echo = new THREE.Line(geo2, mat2)
  group.add(echo)

  return { group, primary, echo, totalVerts: pts1.length }
}

/** Creates a stylized watercolor-paper mesh paired with crisp double-pass hand-sketched ink edges. */
function createSketchSolid(
  geometry: THREE.BufferGeometry,
  options: {
    fillColor: number
    fillOpacity?: number
    inkColor?: number
    inkOpacity?: number
    thresholdAngle?: number
  },
): THREE.Group {
  const group = new THREE.Group()

  const fillMat = new THREE.MeshLambertMaterial({
    color: options.fillColor,
    transparent: true,
    opacity: options.fillOpacity ?? 0.9,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
  const mesh = new THREE.Mesh(geometry, fillMat)
  group.add(mesh)

  const edgesGeo = new THREE.EdgesGeometry(geometry, options.thresholdAngle ?? 16)
  const inkMat = new THREE.LineBasicMaterial({
    color: options.inkColor ?? 0x1e3a8a,
    transparent: true,
    opacity: options.inkOpacity ?? 0.78,
  })
  const edges = new THREE.LineSegments(edgesGeo, inkMat)
  group.add(edges)

  // Subtle offset pencil echo pass for authentic hand-drafted look
  const echoMat = new THREE.LineBasicMaterial({
    color: 0x3b82f6,
    transparent: true,
    opacity: (options.inkOpacity ?? 0.78) * 0.28,
  })
  const echoEdges = new THREE.LineSegments(edgesGeo.clone(), echoMat)
  echoEdges.position.set(0.012, 0.012, 0.012)
  group.add(echoEdges)

  return group
}

/** Builds a floating hand-drawn sketchbook island with faceted underside & paper plateau. */
function createFloatingIsland(radius: number, depth: number, fillTop: number, fillRock: number): THREE.Group {
  const island = new THREE.Group()

  // Top vellum meadow / studio terrace
  const topGeo = new THREE.CylinderGeometry(radius, radius * 0.96, 0.16, 9, 1)
  const top = createSketchSolid(topGeo, {
    fillColor: fillTop,
    fillOpacity: 0.94,
    inkColor: 0x1e3a8a,
    inkOpacity: 0.74,
    thresholdAngle: 12,
  })
  top.position.y = 0.08
  island.add(top)

  // Sculpted hand-drawn faceted underside cliff
  const rockGeo = new THREE.ConeGeometry(radius * 0.94, depth, 7, 1)
  rockGeo.rotateX(Math.PI)
  const pos = rockGeo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const w = 0.08 * radius
    pos.setXYZ(
      i,
      x + (hash(i * 11.3 + radius) - 0.5) * w,
      y,
      z + (hash(i * 17.9 + depth) - 0.5) * w,
    )
  }
  rockGeo.computeVertexNormals()

  const rock = createSketchSolid(rockGeo, {
    fillColor: fillRock,
    fillOpacity: 0.88,
    inkColor: 0x1e40af,
    inkOpacity: 0.62,
    thresholdAngle: 10,
  })
  rock.position.y = -depth * 0.5
  island.add(rock)

  // Hand-sketched contour ring floating just below the island rim
  const ringPts: THREE.Vector3[] = []
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2
    ringPts.push(new THREE.Vector3(Math.cos(a) * radius * 1.12, -0.05, Math.sin(a) * radius * 1.12))
  }
  const contour = createDoubleInkLine(ringPts, {
    color: 0x3b82f6,
    echoColor: 0xd97706,
    opacity: 0.35,
    echoOpacity: 0.24,
    jitter: 0.025,
    seed: Math.round(radius * 100),
  })
  island.add(contour.group)

  return island
}

/** Builds a miniature hand-drawn paper tree / studio cypress. */
function createSketchTree(scale: number): THREE.Group {
  const tree = new THREE.Group()
  const trunk = createSketchSolid(new THREE.CylinderGeometry(0.03 * scale, 0.045 * scale, 0.24 * scale, 5), {
    fillColor: 0xfef3c7,
    inkColor: 0x92400e,
    inkOpacity: 0.7,
  })
  trunk.position.y = 0.12 * scale
  tree.add(trunk)

  const crown = createSketchSolid(new THREE.ConeGeometry(0.18 * scale, 0.52 * scale, 6), {
    fillColor: 0xdbeafe,
    inkColor: 0x1d4ed8,
    inkOpacity: 0.72,
  })
  crown.position.y = 0.44 * scale
  tree.add(crown)

  return tree
}

/** Builds a 3D folded origami paper crane / bird with independently animated left & right wings. */
function createOrigamiBird(scale: number): {
  group: THREE.Group
  leftWing: THREE.Group
  rightWing: THREE.Group
} {
  const group = new THREE.Group()

  // Sleek folded body fuselage
  const bodyGeo = new THREE.ConeGeometry(0.055 * scale, 0.38 * scale, 4)
  bodyGeo.rotateX(Math.PI / 2)
  const body = createSketchSolid(bodyGeo, {
    fillColor: 0xffffff,
    fillOpacity: 0.96,
    inkColor: 0x1e3a8a,
    inkOpacity: 0.86,
    thresholdAngle: 5,
  })
  group.add(body)

  const makeWing = (side: 1 | -1) => {
    const pivot = new THREE.Group()
    const shape = new THREE.BufferGeometry()
    const s = scale
    const vertices = new Float32Array([
      0, 0, 0.1 * s,
      side * 0.36 * s, 0.04 * s, -0.04 * s,
      0, 0, -0.14 * s,
    ])
    shape.setAttribute("position", new THREE.BufferAttribute(vertices, 3))
    shape.computeVertexNormals()
    const mat = new THREE.MeshLambertMaterial({
      color: side === 1 ? 0xf8fbff : 0xe0f2fe,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
    })
    pivot.add(new THREE.Mesh(shape, mat))
    const outline = createDoubleInkLine(
      [
        new THREE.Vector3(0, 0, 0.1 * s),
        new THREE.Vector3(side * 0.36 * s, 0.04 * s, -0.04 * s),
        new THREE.Vector3(0, 0, -0.14 * s),
        new THREE.Vector3(0, 0, 0.1 * s),
      ],
      { color: 0x1e3a8a, echoColor: 0xd97706, opacity: 0.85, echoOpacity: 0.35, jitter: 0.006, seed: side === 1 ? 11 : 23 },
    )
    pivot.add(outline.group)
    return pivot
  }

  const leftWing = makeWing(-1)
  const rightWing = makeWing(1)
  group.add(leftWing, rightWing)
  return { group, leftWing, rightWing }
}

/** Builds a hand-drawn floating paper cloud cluster. */
function createSketchCloud(scale: number): THREE.Group {
  const cloud = new THREE.Group()
  const puffs = [
    { x: 0, y: 0.08, z: 0, r: 0.28 },
    { x: -0.25, y: 0, z: 0.04, r: 0.21 },
    { x: 0.27, y: 0.01, z: -0.03, r: 0.22 },
    { x: 0.06, y: -0.02, z: 0.16, r: 0.18 },
  ]
  for (const p of puffs) {
    const puff = createSketchSolid(new THREE.IcosahedronGeometry(p.r * scale, 1), {
      fillColor: 0xffffff,
      fillOpacity: 0.72,
      inkColor: 0x60a5fa,
      inkOpacity: 0.38,
      thresholdAngle: 26,
    })
    puff.position.set(p.x * scale, p.y * scale, p.z * scale)
    cloud.add(puff)
  }
  return cloud
}

/**
 * Constructs Sutradhar's 12-second choreographed 3D Hand-Drawn Sketchbook World.
 *
 * Act I  (0.00 - 0.24): Architect's hand-sketched blueprint plane & golden Sutra threads draw themselves live
 * Act II (0.24 - 0.50): Floating watercolor-and-ink islands, observatory spire, windmill & arched bridges rise
 * Act III(0.50 - 0.76): Origami paper cranes soar, memory constellations & celestial compass weave overhead
 * Act IV (0.76 - 1.00): Full living hand-drawn world blooms in sunlit porcelain, cobalt ink & artisan gold
 */
export function buildSutradharHandDrawnWorld(particleSprite: THREE.CanvasTexture | null): HandDrawnWorldController {
  const group = new THREE.Group()

  // 1. Hand-Drawn Architect's Drafting Grid Plane (draws outward progressively in Act I)
  const draftingGroup = new THREE.Group()
  draftingGroup.position.y = -2.2
  const gridLines: Array<{ primary: THREE.Line; echo: THREE.Line; totalVerts: number }> = []
  const gridExtent = 8.4
  const gridStep = 1.4
  let seed = 10
  for (let v = -gridExtent; v <= gridExtent + 0.01; v += gridStep) {
    const ptsX: THREE.Vector3[] = []
    const ptsZ: THREE.Vector3[] = []
    for (let s = 0; s <= 18; s++) {
      const t = -gridExtent + (s / 18) * (gridExtent * 2)
      ptsX.push(new THREE.Vector3(t, 0, v))
      ptsZ.push(new THREE.Vector3(v, 0, t))
    }
    const lx = createDoubleInkLine(ptsX, {
      color: 0x93c5fd,
      echoColor: 0xbfdbfe,
      opacity: 0.26,
      echoOpacity: 0.14,
      jitter: 0.028,
      seed: seed++,
    })
    const lz = createDoubleInkLine(ptsZ, {
      color: 0x93c5fd,
      echoColor: 0xbfdbfe,
      opacity: 0.26,
      echoOpacity: 0.14,
      jitter: 0.028,
      seed: seed++,
    })
    draftingGroup.add(lx.group, lz.group)
    gridLines.push(lx, lz)
  }
  group.add(draftingGroup)

  // 2. Central Floating Artisan Island + Observatory Lighthouse + Turning Windmill
  const centralWorld = new THREE.Group()
  const mainIsland = createFloatingIsland(1.75, 1.85, 0xf8fbff, 0xe0ecff)
  mainIsland.position.set(0, -0.95, 0)
  centralWorld.add(mainIsland)

  // Hand-drawn Observatory Spire (symbolizing Vision & Live Browser)
  const observatory = new THREE.Group()
  observatory.position.set(-0.35, -0.82, -0.15)
  const towerBase = createSketchSolid(new THREE.CylinderGeometry(0.28, 0.36, 0.92, 8), {
    fillColor: 0xffffff,
    inkColor: 0x1e3a8a,
    inkOpacity: 0.84,
  })
  towerBase.position.y = 0.46
  observatory.add(towerBase)

  const dome = createSketchSolid(new THREE.SphereGeometry(0.31, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.55), {
    fillColor: 0xdbeafe,
    inkColor: 0x1d4ed8,
    inkOpacity: 0.85,
  })
  dome.position.y = 0.9
  observatory.add(dome)

  const lantern = createSketchSolid(new THREE.OctahedronGeometry(0.12, 0), {
    fillColor: 0xfef3c7,
    inkColor: 0xd97706,
    inkOpacity: 0.95,
  })
  lantern.position.y = 1.36
  observatory.add(lantern)

  // Golden needle finial
  const finial = createDoubleInkLine(
    [new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(0, 1.66, 0)],
    { color: 0xd97706, echoColor: 0x1d4ed8, opacity: 0.9, jitter: 0.008, seed: 88 },
  )
  observatory.add(finial.group)
  centralWorld.add(observatory)

  // Hand-drawn Artisan Windmill (symbolizing Autonomous Momentum)
  const windmill = new THREE.Group()
  windmill.position.set(0.66, -0.82, 0.32)
  const millBody = createSketchSolid(new THREE.CylinderGeometry(0.14, 0.24, 0.72, 6), {
    fillColor: 0xfffbeb,
    inkColor: 0x1e3a8a,
    inkOpacity: 0.8,
  })
  millBody.position.y = 0.36
  windmill.add(millBody)

  const millRoof = createSketchSolid(new THREE.ConeGeometry(0.18, 0.24, 6), {
    fillColor: 0xbfdbfe,
    inkColor: 0x1d4ed8,
    inkOpacity: 0.85,
  })
  millRoof.position.y = 0.84
  windmill.add(millRoof)

  const sails = new THREE.Group()
  sails.position.set(0, 0.64, 0.2)
  for (let b = 0; b < 4; b++) {
    const bladeWrap = new THREE.Group()
    bladeWrap.rotation.z = (b * Math.PI) / 2
    const blade = createSketchSolid(new THREE.BoxGeometry(0.08, 0.44, 0.015), {
      fillColor: 0xffffff,
      inkColor: 0x1d4ed8,
      inkOpacity: 0.82,
    })
    blade.position.y = 0.24
    bladeWrap.add(blade)
    sails.add(bladeWrap)
  }
  windmill.add(sails)
  centralWorld.add(windmill)

  // Hand-drawn miniature studio trees on main island
  const treePositions = [
    { x: -1.05, z: 0.42, s: 0.82 },
    { x: -0.82, z: 0.78, s: 0.62 },
    { x: 1.02, z: -0.46, s: 0.74 },
    { x: 0.25, z: -0.88, s: 0.68 },
  ]
  for (const tp of treePositions) {
    const t = createSketchTree(tp.s)
    t.position.set(tp.x, -0.82, tp.z)
    centralWorld.add(t)
  }
  group.add(centralWorld)

  // 3. Satellite Floating Islands (Memory Isle on Left, Creation Isle on Right)
  const leftIslandGroup = new THREE.Group()
  const leftIsland = createFloatingIsland(0.92, 1.05, 0xf0f9ff, 0xdbeafe)
  leftIslandGroup.add(leftIsland)
  const memoryCrystal = createSketchSolid(new THREE.OctahedronGeometry(0.32, 0), {
    fillColor: 0xe0f2fe,
    inkColor: 0x0284c7,
    inkOpacity: 0.88,
  })
  memoryCrystal.position.y = 0.56
  leftIslandGroup.add(memoryCrystal)
  const leftTree = createSketchTree(0.58)
  leftTree.position.set(-0.42, 0.14, 0.24)
  leftIslandGroup.add(leftTree)
  leftIslandGroup.position.set(-3.15, -0.35, -0.65)
  group.add(leftIslandGroup)

  const rightIslandGroup = new THREE.Group()
  const rightIsland = createFloatingIsland(0.86, 0.98, 0xfffbeb, 0xe0e7ff)
  rightIslandGroup.add(rightIsland)
  const studioArch = createSketchSolid(new THREE.TorusGeometry(0.32, 0.06, 6, 12, Math.PI), {
    fillColor: 0xffffff,
    inkColor: 0xd97706,
    inkOpacity: 0.88,
  })
  studioArch.position.y = 0.16
  rightIslandGroup.add(studioArch)
  const rightTree = createSketchTree(0.6)
  rightTree.position.set(0.38, 0.14, -0.2)
  rightIslandGroup.add(rightTree)
  rightIslandGroup.position.set(3.1, -0.18, -0.5)
  group.add(rightIslandGroup)

  // 4. Sweeping Progressive Hand-Drawn Sutra Silk Threads & Island Bridges (draw live!)
  const progressiveCurves: Array<{
    primary: THREE.Line
    echo: THREE.Line
    totalVerts: number
    startAt: number
    endAt: number
  }> = []

  const addProgressiveCurve = (
    controlPoints: THREE.Vector3[],
    color: number,
    echoColor: number,
    startAt: number,
    endAt: number,
    curveSeed: number,
    segments = 96,
  ) => {
    const curve = new THREE.CatmullRomCurve3(controlPoints)
    const sampled = curve.getPoints(segments)
    const built = createDoubleInkLine(sampled, {
      color,
      echoColor,
      opacity: 0.86,
      echoOpacity: 0.36,
      jitter: 0.018,
      seed: curveSeed,
    })
    built.primary.geometry.setDrawRange(0, 0)
    built.echo.geometry.setDrawRange(0, 0)
    group.add(built.group)
    progressiveCurves.push({
      primary: built.primary,
      echo: built.echo,
      totalVerts: built.totalVerts,
      startAt,
      endAt,
    })
  }

  // Primary Golden Sutra Thread weaving across the entire world (Act I -> Act II)
  addProgressiveCurve(
    [
      new THREE.Vector3(-4.4, -1.6, 1.2),
      new THREE.Vector3(-2.6, -0.2, 0.3),
      new THREE.Vector3(-1.1, 0.75, 0.85),
      new THREE.Vector3(0.0, 0.55, 0.0),
      new THREE.Vector3(1.25, 0.95, -0.45),
      new THREE.Vector3(2.8, 0.15, -0.15),
      new THREE.Vector3(4.5, 1.35, -1.1),
    ],
    0xd97706,
    0xf59e0b,
    0.0,
    0.34,
    301,
    120,
  )

  // Cobalt Bridge Thread linking Main Island <-> Memory Isle (Act II)
  addProgressiveCurve(
    [
      new THREE.Vector3(-1.45, -0.82, -0.25),
      new THREE.Vector3(-2.15, -0.22, -0.45),
      new THREE.Vector3(-2.75, -0.25, -0.6),
    ],
    0x1d4ed8,
    0x60a5fa,
    0.22,
    0.48,
    302,
    64,
  )

  // Cobalt Bridge Thread linking Main Island <-> Creation Isle (Act II)
  addProgressiveCurve(
    [
      new THREE.Vector3(1.42, -0.82, -0.18),
      new THREE.Vector3(2.2, -0.12, -0.35),
      new THREE.Vector3(2.75, -0.08, -0.48),
    ],
    0x0284c7,
    0x38bdf8,
    0.26,
    0.52,
    303,
    64,
  )

  // Ascending Thought-Spiral Thread weaving up to the Celestial Compass (Act III)
  const spiralPts: THREE.Vector3[] = []
  for (let i = 0; i <= 32; i++) {
    const u = i / 32
    const ang = u * Math.PI * 3.2 - 0.8
    const rad = 2.4 - u * 0.85
    spiralPts.push(new THREE.Vector3(Math.cos(ang) * rad, -0.6 + u * 3.1, Math.sin(ang) * rad * 0.72))
  }
  addProgressiveCurve(spiralPts, 0x2563eb, 0xd97706, 0.44, 0.78, 304, 128)

  // Counter-Harmonic Sky Ribbon (Act III -> IV)
  const skyRibbonPts: THREE.Vector3[] = []
  for (let i = 0; i <= 28; i++) {
    const u = i / 28
    const ang = -u * Math.PI * 2.4 + 1.1
    const rad = 2.95 - u * 0.45
    skyRibbonPts.push(new THREE.Vector3(Math.cos(ang) * rad, 0.35 + Math.sin(u * Math.PI) * 1.65, Math.sin(ang) * rad * 0.65))
  }
  addProgressiveCurve(skyRibbonPts, 0x0284c7, 0x93c5fd, 0.52, 0.84, 305, 112)

  // 5. Hand-Drawn Celestial Compass & Astrolabe Rings Overhead (blooms in Act III -> IV)
  const celestialGroup = new THREE.Group()
  celestialGroup.position.set(0, 1.35, -0.95)

  const makeSketchRing = (radius: number, color: number, echoColor: number, ringSeed: number) => {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i <= 72; i++) {
      const a = (i / 72) * Math.PI * 2
      pts.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0))
    }
    return createDoubleInkLine(pts, {
      color,
      echoColor,
      opacity: 0.44,
      echoOpacity: 0.22,
      jitter: 0.022,
      seed: ringSeed,
    }).group
  }

  const compassOuter = makeSketchRing(2.35, 0x1e40af, 0x60a5fa, 401)
  compassOuter.rotation.x = Math.PI * 0.36
  const compassMid = makeSketchRing(1.72, 0xd97706, 0xfbbf24, 402)
  compassMid.rotation.x = -Math.PI * 0.28
  compassMid.rotation.y = Math.PI * 0.22
  const compassInner = makeSketchRing(1.12, 0x0284c7, 0x93c5fd, 403)
  compassInner.rotation.x = Math.PI * 0.16
  celestialGroup.add(compassOuter, compassMid, compassInner)

  // Floating constellation memory-lantern nodes around the celestial sphere
  const lanterns: THREE.Group[] = []
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const node = createSketchSolid(new THREE.OctahedronGeometry(0.085, 0), {
      fillColor: i % 2 === 0 ? 0xfef3c7 : 0xe0f2fe,
      inkColor: i % 2 === 0 ? 0xd97706 : 0x1d4ed8,
      inkOpacity: 0.82,
    })
    node.position.set(Math.cos(a) * 2.1, Math.sin(a * 2) * 0.45, Math.sin(a) * 1.45)
    celestialGroup.add(node)
    lanterns.push(node)
  }
  group.add(celestialGroup)

  // 6. Hand-Drawn Floating Paper Clouds
  const clouds: Array<{ group: THREE.Group; baseX: number; baseY: number; speed: number; phase: number }> = []
  const cloudSpecs = [
    { x: -3.4, y: 1.55, z: -2.2, s: 1.05, speed: 0.14, phase: 0.4 },
    { x: 3.3, y: 1.85, z: -2.5, s: 1.18, speed: 0.11, phase: 2.1 },
    { x: -1.6, y: 2.25, z: -3.1, s: 0.92, speed: 0.09, phase: 4.0 },
    { x: 1.9, y: 1.15, z: -1.9, s: 0.78, speed: 0.16, phase: 5.1 },
  ]
  for (const cs of cloudSpecs) {
    const c = createSketchCloud(cs.s)
    c.position.set(cs.x, cs.y, cs.z)
    group.add(c)
    clouds.push({ group: c, baseX: cs.x, baseY: cs.y, speed: cs.speed, phase: cs.phase })
  }

  // 7. Soaring 3D Hand-Folded Origami Paper Cranes
  const birdSpecs = [
    { radius: 2.8, height: 0.75, yBase: 0.85, speed: 0.34, phase: 0.0, scale: 0.92 },
    { radius: 3.4, height: 0.6, yBase: 1.25, speed: 0.28, phase: 2.15, scale: 0.78 },
    { radius: 2.3, height: 0.45, yBase: 0.45, speed: 0.39, phase: 4.1, scale: 0.84 },
    { radius: 3.9, height: 0.85, yBase: 1.55, speed: 0.24, phase: 1.2, scale: 0.7 },
  ]
  const birds = birdSpecs.map((spec) => {
    const b = createOrigamiBird(spec.scale)
    group.add(b.group)
    return { ...b, spec }
  })

  // 8. Luminous Ink-Spark & Golden-Dust Atmosphere
  const sparkCount = 260
  const sparkGeo = new THREE.BufferGeometry()
  const sparkPos = new Float32Array(sparkCount * 3)
  const sparkCol = new Float32Array(sparkCount * 3)
  const sparkPalette = [0x1d4ed8, 0x2563eb, 0x0284c7, 0xd97706, 0xf59e0b]
  const tmpColor = new THREE.Color()
  for (let i = 0; i < sparkCount; i++) {
    const fi = i + 1
    const a = fi * 2.399963229728653
    const rf = Math.sqrt(fi / sparkCount)
    sparkPos[i * 3] = Math.cos(a) * 6.8 * rf
    sparkPos[i * 3 + 1] = (hash(fi * 3.7) - 0.38) * 5.2
    sparkPos[i * 3 + 2] = Math.sin(a) * 5.6 * rf
    tmpColor.setHex(sparkPalette[i % sparkPalette.length]!)
    sparkCol[i * 3] = tmpColor.r
    sparkCol[i * 3 + 1] = tmpColor.g
    sparkCol[i * 3 + 2] = tmpColor.b
  }
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkPos, 3))
  sparkGeo.setAttribute("color", new THREE.BufferAttribute(sparkCol, 3))
  const sparks = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      size: 0.13,
      map: particleSprite ?? undefined,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      vertexColors: true,
      sizeAttenuation: true,
    }),
  )
  group.add(sparks)

  const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
    return t * t * (3 - 2 * t)
  }

  const update = (elapsed: number, p: number, camera: THREE.PerspectiveCamera) => {
    // Stage progression envelopes across the 12s story
    const gridDraw = smoothstep(0.0, 0.22, p)
    const islandsRise = smoothstep(0.08, 0.36, p)
    const satellitesRise = smoothstep(0.2, 0.5, p)
    const celestialBloom = smoothstep(0.42, 0.78, p)
    const birdsAppear = smoothstep(0.32, 0.58, p)

    // 1. Progressive architect's drafting grid drawing
    for (const line of gridLines) {
      const count = Math.max(2, Math.floor(line.totalVerts * gridDraw))
      line.primary.geometry.setDrawRange(0, count)
      line.echo.geometry.setDrawRange(0, count)
    }

    // 2. Central artisan island floats gently upward into place
    const floatMain = Math.sin(elapsed * 0.9) * 0.08
    centralWorld.position.y = -1.65 * (1 - islandsRise) + floatMain
    centralWorld.scale.setScalar(0.62 + 0.38 * islandsRise)
    centralWorld.rotation.y = Math.sin(elapsed * 0.24) * 0.14

    // Windmill sails & observatory lantern crystal rotate smoothly
    sails.rotation.z = -elapsed * 1.15
    lantern.rotation.y = elapsed * 1.2
    lantern.position.y = 1.36 + Math.sin(elapsed * 2.1) * 0.04

    // 3. Satellite islands rise & bob out of phase
    leftIslandGroup.position.y = -0.35 - 1.5 * (1 - satellitesRise) + Math.sin(elapsed * 0.85 + 1.2) * 0.1
    leftIslandGroup.scale.setScalar(0.001 + 0.999 * satellitesRise)
    memoryCrystal.rotation.y = elapsed * 0.9
    memoryCrystal.position.y = 0.56 + Math.sin(elapsed * 1.8) * 0.06

    rightIslandGroup.position.y = -0.18 - 1.5 * (1 - satellitesRise) + Math.sin(elapsed * 0.78 + 2.7) * 0.1
    rightIslandGroup.scale.setScalar(0.001 + 0.999 * satellitesRise)
    studioArch.rotation.y = Math.sin(elapsed * 0.4) * 0.22

    // 4. Progressive live-ink Sutra threads & island bridges draw themselves in 3D
    for (const curve of progressiveCurves) {
      const localT = smoothstep(curve.startAt, curve.endAt, p)
      const count = Math.floor(curve.totalVerts * localT)
      curve.primary.geometry.setDrawRange(0, count)
      curve.echo.geometry.setDrawRange(0, count)
    }

    // 5. Celestial hand-drawn compass & memory lanterns bloom overhead
    celestialGroup.scale.setScalar(0.001 + 0.999 * celestialBloom)
    compassOuter.rotation.z = elapsed * 0.18
    compassMid.rotation.z = -elapsed * 0.24
    compassInner.rotation.z = elapsed * 0.31
    celestialGroup.rotation.y = elapsed * 0.12
    lanterns.forEach((node, idx) => {
      node.rotation.y = elapsed * (0.7 + idx * 0.1)
      node.rotation.x = elapsed * 0.45
    })

    // 6. Paper clouds drift calmly across the sketchbook sky
    for (const c of clouds) {
      c.group.position.x = c.baseX + Math.sin(elapsed * c.speed + c.phase) * 0.55
      c.group.position.y = c.baseY + Math.cos(elapsed * c.speed * 1.3 + c.phase) * 0.12
      c.group.scale.setScalar(0.45 + 0.55 * islandsRise)
    }

    // 7. Folded 3D origami cranes soar along smooth elliptical arcs with flapping wings
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]!
      const ang = elapsed * b.spec.speed + b.spec.phase
      const nextAng = ang + 0.06
      const bx = Math.cos(ang) * b.spec.radius
      const by = b.spec.yBase + Math.sin(ang * 2) * b.spec.height * 0.42
      const bz = Math.sin(ang) * b.spec.radius * 0.68
      const nx = Math.cos(nextAng) * b.spec.radius
      const ny = b.spec.yBase + Math.sin(nextAng * 2) * b.spec.height * 0.42
      const nz = Math.sin(nextAng) * b.spec.radius * 0.68

      b.group.position.set(bx, by, bz)
      b.group.lookAt(nx, ny, nz)
      b.group.scale.setScalar(0.001 + 0.999 * birdsAppear)

      const flap = Math.sin(elapsed * 5.2 + i * 1.7) * 0.48
      b.leftWing.rotation.z = flap
      b.rightWing.rotation.z = -flap
    }

    // 8. Golden ink-sparks drift upward like studio inspiration
    sparks.rotation.y = elapsed * 0.055
    sparks.position.y = Math.sin(elapsed * 0.4) * 0.14

    // 9. Sweeping cinematic camera arc across the 4 Acts
    const camAngle = -0.32 + p * 0.64
    const camRadius = 8.4 - smoothstep(0.0, 0.5, p) * 0.85 + smoothstep(0.75, 1.0, p) * 0.45
    const camY = 0.65 + smoothstep(0.35, 0.85, p) * 0.95
    camera.position.set(Math.sin(camAngle) * camRadius, camY, Math.cos(camAngle) * camRadius)
    camera.lookAt(0, 0.18, 0)
  }

  return { group, update }
}
