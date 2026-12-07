// Procedural stand-ins for the demo mode: small, original models built from three.js primitives.
import * as THREE from 'three'

export type DemoShape = 'vase' | 'crystal' | 'mushroom' | 'rocket' | 'tree' | 'robot' | 'knot'

const std = (color: string, rough = 0.5, metal = 0, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra })

function lathe(points: [number, number][], segs = 64) {
  return new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segs)
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, pos?: [number, number, number], rot?: [number, number, number]) {
  const o = new THREE.Mesh(g, m)
  if (pos) o.position.set(...pos)
  if (rot) o.rotation.set(...rot)
  o.castShadow = true
  o.receiveShadow = true
  return o
}

export function buildShape(shape: DemoShape): THREE.Group {
  const g = new THREE.Group()
  switch (shape) {
    case 'vase': {
      const pts: [number, number][] = []
      for (let i = 0; i <= 40; i++) {
        const y = i / 40
        const r = 0.18 + 0.32 * Math.sin(Math.PI * (y * 0.85 + 0.1)) ** 1.4 + (y > 0.9 ? (y - 0.9) * 1.6 : 0)
        pts.push([r, y * 1.6])
      }
      const geo = lathe(pts, 96)
      const col = new THREE.Color()
      const pos = geo.attributes.position
      const colors = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i) / 1.6
        col.setHSL(0.48 + 0.06 * y, 0.6, 0.16 + 0.16 * Math.sin(y * 18) ** 2)
        colors.set([col.r, col.g, col.b], i * 3)
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
      const m = std('#ffffff', 0.18, 0.05, { vertexColors: true, side: THREE.DoubleSide })
      g.add(mesh(geo, m))
      break
    }
    case 'crystal': {
      const mats = ['#9b6dff', '#b58cff', '#7e4fe0', '#c9a8ff'].map((c) => std(c, 0.15, 0.1, { flatShading: true, transparent: true, opacity: 0.92 }))
      const rock = mesh(new THREE.DodecahedronGeometry(0.55, 0), std('#3a3540', 0.9, 0, { flatShading: true }), [0, 0.2, 0])
      rock.scale.set(1.3, 0.45, 1.1)
      g.add(rock)
      const spec: [number, number, number, number, number][] = [
        [0, 0.95, 0, 0.18, 1.3], [0.32, 0.7, 0.1, 0.12, 0.9], [-0.3, 0.65, -0.12, 0.13, 0.85],
        [0.12, 0.6, -0.33, 0.1, 0.7], [-0.15, 0.55, 0.3, 0.1, 0.65],
      ]
      spec.forEach(([x, y, z, r, h], i) => {
        const c = mesh(new THREE.CylinderGeometry(0, r, h, 6, 1), mats[i % mats.length], [x, y, z])
        c.rotation.set(z * 0.9, 0, -x * 0.9)
        const base = mesh(new THREE.CylinderGeometry(r, r, h * 0.35, 6), mats[i % mats.length], [0, -h * 0.6, 0])
        c.add(base)
        g.add(c)
      })
      break
    }
    case 'mushroom': {
      g.add(mesh(lathe([[0.2, 0], [0.17, 0.3], [0.15, 0.6], [0.17, 0.75], [0, 0.75]]), std('#efe6d2', 0.8), [0, 0, 0]))
      const cap = lathe([[0, 1.15], [0.25, 1.12], [0.48, 1.0], [0.62, 0.82], [0.6, 0.72], [0.18, 0.74]], 72)
      g.add(mesh(cap, std('#c8322b', 0.45)))
      const spot = std('#fff7e8', 0.7)
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4, t = 0.25 + (i % 3) * 0.12
        const r = 0.15 + t * 0.9
        const y = 1.15 - t * t * 1.6 - 0.02
        const s = mesh(new THREE.SphereGeometry(0.045 + (i % 2) * 0.02, 12, 8), spot, [Math.cos(a) * r * 0.9, y, Math.sin(a) * r * 0.9])
        s.scale.y = 0.4
        g.add(s)
      }
      g.add(mesh(new THREE.CylinderGeometry(0.55, 0.6, 0.06, 32), std('#4c6b2f', 0.95), [0, 0.0, 0]))
      break
    }
    case 'rocket': {
      g.add(mesh(lathe([[0, 0.2], [0.22, 0.25], [0.28, 0.6], [0.27, 1.2], [0.2, 1.5], [0, 1.75]], 64), std('#f2f2f2', 0.3, 0.2)))
      g.add(mesh(new THREE.TorusGeometry(0.28, 0.035, 12, 48), std('#e2533c', 0.4), [0, 1.05, 0], [Math.PI / 2, 0, 0]))
      g.add(mesh(new THREE.CircleGeometry(0.1, 32), std('#5fc8ff', 0.05, 0.5, { emissive: '#1a5a80' }), [0, 0.95, 0.276]))
      for (let i = 0; i < 3; i++) {
        const fin = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.32, -0.12), new THREE.Vector2(0.3, 0.12), new THREE.Vector2(0, 0.5)])
        const f = mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: false }), std('#e2533c', 0.4))
        const a = (i / 3) * Math.PI * 2
        f.position.set(Math.sin(a) * 0.24, 0.2, Math.cos(a) * 0.24)
        f.rotation.y = a - Math.PI / 2
        g.add(f)
      }
      g.add(mesh(new THREE.ConeGeometry(0.16, 0.25, 24, 1, true), std('#ffb347', 0.4, 0, { emissive: '#ff7a00', emissiveIntensity: 0.8, side: THREE.DoubleSide }), [0, 0.1, 0], [Math.PI, 0, 0]))
      break
    }
    case 'tree': {
      g.add(mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.5, 10), std('#6b4428', 0.9), [0, 0.25, 0]))
      const leaf = ['#2f7d4a', '#3a9257', '#46a864']
      ;[[0.65, 0.7, 0.75], [0.5, 0.6, 1.15], [0.34, 0.5, 1.5]].forEach(([r, h, y], i) =>
        g.add(mesh(new THREE.ConeGeometry(r, h, 9, 1), std(leaf[i], 0.8, 0, { flatShading: true }), [0, y, 0], [0, i * 0.4, 0])))
      g.add(mesh(new THREE.CylinderGeometry(0.5, 0.55, 0.08, 9), std('#7a6a55', 1, 0, { flatShading: true }), [0, 0.0, 0]))
      break
    }
    case 'robot': {
      const body = std('#d9dde3', 0.35, 0.6)
      const dark = std('#2a2f38', 0.5, 0.3)
      const glow = std('#53f5c6', 0.2, 0, { emissive: '#2bd9a3', emissiveIntensity: 1.2 })
      g.add(mesh(new THREE.CapsuleGeometry(0.3, 0.3, 8, 24), body, [0, 0.62, 0]))
      g.add(mesh(new THREE.BoxGeometry(0.62, 0.42, 0.5, 2, 2, 2), body, [0, 1.28, 0]))
      g.add(mesh(new THREE.BoxGeometry(0.5, 0.22, 0.02), dark, [0, 1.3, 0.255]))
      g.add(mesh(new THREE.SphereGeometry(0.05, 16, 12), glow, [-0.12, 1.3, 0.27]))
      g.add(mesh(new THREE.SphereGeometry(0.05, 16, 12), glow, [0.12, 1.3, 0.27]))
      g.add(mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.22), dark, [0, 1.6, 0]))
      g.add(mesh(new THREE.SphereGeometry(0.045, 12, 8), glow, [0, 1.73, 0]))
      for (const s of [-1, 1]) {
        g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.35, 6, 12), dark, [s * 0.4, 0.62, 0], [0, 0, s * 0.25]))
        g.add(mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.3, 16), dark, [s * 0.15, 0.15, 0]))
      }
      break
    }
    case 'knot': {
      g.add(mesh(new THREE.TorusKnotGeometry(0.42, 0.14, 220, 32, 2, 3), std('#d88a4a', 0.28, 0.9), [0, 0.75, 0]))
      break
    }
  }
  return g
}
