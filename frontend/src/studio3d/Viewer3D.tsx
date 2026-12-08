import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildShape, type DemoShape } from './shapes'

export type RenderMode = 'textured' | 'clay' | 'wireframe' | 'normals'

export interface Stats {
  triangles: number
  vertices: number
  meshes: number
  size: [number, number, number]
}

export interface ViewerHandle {
  resetView(): void
  screenshot(): string | null
}

interface Props {
  url?: string
  demo?: DemoShape
  mode: RenderMode
  grid: boolean
  autoRotate: boolean
  onStats?: (s: Stats | null) => void
  onError?: (msg: string | null) => void
  onLoading?: (b: boolean) => void
}

const CLAY = new THREE.MeshStandardMaterial({ color: '#b9bec6', roughness: 0.75, metalness: 0 })
const WIRE_BASE = new THREE.MeshStandardMaterial({ color: '#15191f', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
const WIRE_LINE = new THREE.LineBasicMaterial({ color: '#4be3b0', transparent: true, opacity: 0.55 })
const NORMALS = new THREE.MeshNormalMaterial()

/** Normalize to ~1.6 units tall, centered, standing on y = 0. */
function fit(obj: THREE.Object3D) {
  const box = new THREE.Box3().setFromObject(obj)
  const size = box.getSize(new THREE.Vector3())
  const s = 1.4 / Math.max(size.x, size.y, size.z, 1e-6)
  obj.scale.multiplyScalar(s)
  const b2 = new THREE.Box3().setFromObject(obj)
  const c = b2.getCenter(new THREE.Vector3())
  obj.position.x -= c.x
  obj.position.z -= c.z
  obj.position.y -= b2.min.y
}

function statsOf(obj: THREE.Object3D): Stats {
  let triangles = 0, vertices = 0, meshes = 0
  obj.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    meshes++
    const g = m.geometry
    vertices += g.attributes.position.count
    triangles += (g.index ? g.index.count : g.attributes.position.count) / 3
  })
  const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3())
  return { triangles: Math.round(triangles), vertices, meshes, size: [size.x, size.y, size.z] }
}

function applyMode(root: THREE.Object3D, mode: RenderMode) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh) return
    if (!m.userData.orig) m.userData.orig = m.material
    let lines = m.userData.wire as THREE.LineSegments | undefined
    if (mode === 'wireframe' && !lines) {
      lines = new THREE.LineSegments(new THREE.WireframeGeometry(m.geometry), WIRE_LINE)
      lines.raycast = () => {}
      m.add(lines)
      m.userData.wire = lines
    }
    if (lines) lines.visible = mode === 'wireframe'
    m.material = mode === 'textured' ? m.userData.orig : mode === 'clay' ? CLAY : mode === 'normals' ? NORMALS : WIRE_BASE
  })
}

export const Viewer3D = forwardRef<ViewerHandle, Props>(function Viewer3D(
  { url, demo, mode, grid, autoRotate, onStats, onError, onLoading }, ref,
) {
  const host = useRef<HTMLDivElement>(null)
  const ctx = useRef<{
    renderer: THREE.WebGLRenderer
    scene: THREE.Scene
    camera: THREE.PerspectiveCamera
    controls: OrbitControls
    gridObj: THREE.Object3D
    model: THREE.Object3D | null
  } | null>(null)
  const modeRef = useRef(mode)
  modeRef.current = mode

  // one renderer for the component's lifetime
  useEffect(() => {
    const el = host.current!
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    el.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.8

    const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.autoRotateSpeed = 1.6
    controls.minDistance = 0.6
    controls.maxDistance = 20

    const key = new THREE.DirectionalLight('#ffffff', 2.2)
    key.position.set(3, 5, 4)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.radius = 6
    Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 })
    scene.add(key, new THREE.HemisphereLight('#cfe6ff', '#1a1510', 0.6))
    const rim = new THREE.DirectionalLight('#7fffd4', 0.8)
    rim.position.set(-4, 3, -4)
    scene.add(rim)

    const gridObj = new THREE.Group()
    const gh = new THREE.GridHelper(12, 48, '#2f3a44', '#1b232b')
    ;(gh.material as THREE.Material).transparent = true
    ;(gh.material as THREE.Material).opacity = 0.8
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.35 }))
    shadow.rotation.x = -Math.PI / 2
    shadow.receiveShadow = true
    gridObj.add(gh, shadow)
    scene.add(gridObj)

    camera.position.set(2.9, 1.9, 3.7)
    controls.target.set(0, 0.65, 0)

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      camera.aspect = w / Math.max(h, 1)
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    let raf = 0
    const tick = () => {
      controls.update()
      renderer.render(scene, camera)
      raf = requestAnimationFrame(tick)
    }
    tick()

    ctx.current = { renderer, scene, camera, controls, gridObj, model: null }
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      pmrem.dispose()
      renderer.dispose()
      el.removeChild(renderer.domElement)
      ctx.current = null
    }
  }, [])

  // load the model
  useEffect(() => {
    const c = ctx.current
    if (!c) return
    let alive = true
    const set = (obj: THREE.Object3D | null) => {
      if (c.model) c.scene.remove(c.model)
      c.model = obj
      if (obj) {
        fit(obj)
        obj.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
        applyMode(obj, modeRef.current)
        c.scene.add(obj)
      }
      onStats?.(obj ? statsOf(obj) : null)
    }
    onError?.(null)
    if (demo) {
      set(buildShape(demo))
    } else if (url) {
      onLoading?.(true)
      new GLTFLoader().load(
        url,
        (gltf) => { if (alive) { set(gltf.scene); onLoading?.(false) } },
        undefined,
        (e) => { if (alive) { set(null); onLoading?.(false); onError?.(e instanceof Error ? e.message : 'Could not load the model') } },
      )
    } else {
      set(null)
    }
    return () => { alive = false }
  }, [url, demo])

  useEffect(() => { if (ctx.current?.model) applyMode(ctx.current.model, mode) }, [mode])
  useEffect(() => { if (ctx.current) ctx.current.gridObj.visible = grid }, [grid])
  useEffect(() => { if (ctx.current) ctx.current.controls.autoRotate = autoRotate }, [autoRotate])

  useImperativeHandle(ref, () => ({
    resetView() {
      const c = ctx.current
      if (!c) return
      c.camera.position.set(2.9, 1.9, 3.7)
      c.controls.target.set(0, 0.65, 0)
    },
    screenshot() {
      return ctx.current?.renderer.domElement.toDataURL('image/png') ?? null
    },
  }), [])

  return <div className="s3-canvas" ref={host} />
})

// ---------------------------------------------------------------- thumbnails for demo shapes

let thumbRenderer: THREE.WebGLRenderer | null = null
const thumbCache = new Map<string, string>()

export function demoThumb(shape: DemoShape): string {
  const hit = thumbCache.get(shape)
  if (hit) return hit
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    thumbRenderer.setSize(320, 320)
    thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping
  }
  const r = thumbRenderer
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(r)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.8
  const key = new THREE.DirectionalLight('#ffffff', 2)
  key.position.set(3, 5, 4)
  scene.add(key, new THREE.HemisphereLight('#cfe6ff', '#1a1510', 0.6))
  const obj = buildShape(shape)
  fit(obj)
  scene.add(obj)
  const cam = new THREE.PerspectiveCamera(34, 1, 0.01, 50)
  cam.position.set(2.2, 1.6, 2.7)
  cam.lookAt(0, 0.78, 0)
  r.render(scene, cam)
  const url = r.domElement.toDataURL('image/png')
  pmrem.dispose()
  thumbCache.set(shape, url)
  return url
}
