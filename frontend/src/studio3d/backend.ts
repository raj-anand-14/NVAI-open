// 3D Studio: one interface over the real NVAI-open server and an in-browser demo.
// The demo makes the page usable (and previewable) without a GPU server.

import { api, type Asset, type Job, type Mesh3DParams, type ModelInfo } from '../api'
import type { DemoShape } from './shapes'

export type Source = 'text' | 'image'

export interface ModelChoice {
  id: string
  name: string
  textured: boolean
  ready: boolean
  note: string
  vram_gb: number
}

export interface Item {
  id: string
  title: string
  source: Source
  model: string
  created_at: number
  /** GLB address (real server) */
  url?: string
  /** procedural stand-in (demo) */
  demo?: DemoShape
  thumb?: string | null
  sourceImage?: string | null
}

export interface Settings {
  modelId: string | null
  faces: number | null
  seed: number | null
  removeBackground: boolean
  projectFront: boolean
  textureSize: 1024 | 2048 | 4096
}

export interface Progress {
  stage: string
  progress: number
}

export interface Backend {
  demo: boolean
  models(): Promise<ModelChoice[]>
  list(): Promise<Item[]>
  uploadImage(file: File): Promise<{ id: string; url: string }>
  fromImage(imageId: string, imageUrl: string, s: Settings, on: (p: Progress) => void): Promise<Item>
  fromText(prompt: string, s: Settings, on: (p: Progress) => void): Promise<Item>
  remove(id: string): Promise<void>
}

// Same wording the app's Generate panel and MCP server use for a mesh source image.
const MESH_SUFFIX = 'Show the complete object, including any base or plinth that belongs to it, as a '
  + 'single subject, centered and fully visible. It floats in empty space against a plain, flat light '
  + 'grey background, lit by even, diffuse, shadowless studio light. Product shot.'
const MESH_NEGATIVE = 'cast shadow, drop shadow, floor, ground plane, table surface, room, landscape, '
  + 'environment, background objects, multiple objects, cropped, text, watermark'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function itemFromAsset(a: Asset): Item {
  const src = a.meta?.source_image_url ?? null
  return {
    id: a.id,
    title: a.prompt?.trim() || a.filename.replace(/\.glb$/i, ''),
    source: a.meta?.from_text ? 'text' : 'image',
    model: a.model_id,
    created_at: a.created_at,
    url: a.url,
    thumb: a.thumb_url,
    sourceImage: src,
  }
}

async function waitJob(job: Job, on: (p: Progress) => void, base: number, span: number): Promise<Job> {
  for (;;) {
    const j = await api.job(job.id)
    on({ stage: j.stage || j.status, progress: base + span * Math.max(0, Math.min(1, j.progress)) })
    if (j.status === 'done') return j
    if (j.status === 'error') throw new Error(j.error || 'Generation failed')
    if (j.status === 'cancelled') throw new Error('Cancelled')
    await sleep(1000)
  }
}

export const serverBackend: Backend = {
  demo: false,
  async models() {
    const ms: ModelInfo[] = await api.models('3d')
    return ms.map((m) => ({
      id: m.id,
      name: m.name,
      textured: m.workflow === 'trellis2',
      ready: m.runnable,
      note: m.runnable ? m.best_for : 'Not installed: download it under Models',
      vram_gb: m.vram_gb,
    }))
  },
  async list() {
    return (await api.assets('mesh', 200)).map(itemFromAsset)
  },
  async uploadImage(file) {
    const a = await api.upload(file)
    return { id: a.id, url: a.url }
  },
  async fromImage(imageId, _url, s, on) {
    const textured = s.modelId?.toLowerCase().includes('trellis') ?? false
    const p: Mesh3DParams = {
      image_asset_id: imageId,
      model_id: s.modelId,
      seed: s.seed,
      faces: s.faces ?? (textured ? 100000 : -1),
      remove_background: s.removeBackground,
      background_mode: s.removeBackground ? 'birefnet' : 'alpha',
      project_front: s.projectFront,
      ...(textured ? { resolution: 512, texture_size: s.textureSize, clean_specks: true } : {}),
    }
    on({ stage: 'Queued', progress: 0 })
    const job = await waitJob(await api.generate3D(p), on, 0, 1)
    const assets = await api.jobAssets(job.id)
    const mesh = assets.find((a) => a.kind === 'mesh')
    if (!mesh) throw new Error('The job finished without a model')
    return itemFromAsset(mesh)
  },
  async fromText(prompt, s, on) {
    on({ stage: 'Painting the source image', progress: 0 })
    const imgJob = await api.generateImage({
      prompt: `${prompt.trim().replace(/[ .,]+$/, '')}. ${MESH_SUFFIX}`,
      negative_prompt: MESH_NEGATIVE,
      model_id: null,
      steps: null,
      seed: s.seed,
      width: 1024,
      height: 1024,
      batch_size: 1,
    })
    const done = await waitJob(imgJob, (p) => on({ stage: `Image: ${p.stage}`, progress: p.progress }), 0, 0.3)
    const img = (await api.jobAssets(done.id)).find((a) => a.kind === 'image')
    if (!img) throw new Error('No source image was made')
    const item = await this.fromImage(img.id, img.url, s, (p) =>
      on({ stage: `Mesh: ${p.stage}`, progress: 0.3 + 0.7 * p.progress }))
    return { ...item, title: prompt.trim(), source: 'text', sourceImage: img.url }
  },
  async remove(id) {
    await api.deleteAsset(id)
  },
}

// ------------------------------------------------------------------ demo

const DEMO_MODELS: ModelChoice[] = [
  { id: 'trellis2', name: 'TRELLIS.2', textured: true, ready: true, note: 'Shape and PBR textures', vram_gb: 16 },
  { id: 'triposg', name: 'TripoSG', textured: false, ready: true, note: 'Fast, detailed shape only', vram_gb: 8 },
]

function shapeFor(text: string, seed: number): DemoShape {
  const s = text.toLowerCase()
  const rules: [RegExp, DemoShape][] = [
    [/\b(rocket|spaceship|ship|missile|space)/, 'rocket'],
    [/\b(vase|pot|jar|urn|cup|teapot|bottle)/, 'vase'],
    [/\b(crystal|gem|diamond|rock|stone|ore)s?\b/, 'crystal'],
    [/\b(mushroom|fungus|toadstool)/, 'mushroom'],
    [/\b(tree|pine|forest|plant)/, 'tree'],
    [/\b(robot|droid|mech|bot)/, 'robot'],
    [/\b(donut|ring|knot|torus|pretzel)/, 'knot'],
  ]
  for (const [re, shape] of rules) if (re.test(s)) return shape
  const all: DemoShape[] = ['vase', 'crystal', 'mushroom', 'rocket', 'tree', 'robot', 'knot']
  return all[seed % all.length]
}

const STAGES = ['Removing background', 'Building the shape', 'Refining geometry', 'Baking textures', 'Saving GLB']

let demoItems: Item[] = [
  { id: 'd1', title: 'a glazed ceramic vase with a wide rim', source: 'text', model: 'trellis2', created_at: Date.now() / 1000 - 3600, demo: 'vase' },
  { id: 'd2', title: 'a little toy rocket', source: 'text', model: 'trellis2', created_at: Date.now() / 1000 - 7200, demo: 'rocket' },
  { id: 'd3', title: 'a forest mushroom', source: 'image', model: 'triposg', created_at: Date.now() / 1000 - 9000, demo: 'mushroom' },
  { id: 'd4', title: 'an amethyst crystal cluster', source: 'text', model: 'trellis2', created_at: Date.now() / 1000 - 86000, demo: 'crystal' },
  { id: 'd5', title: 'a friendly desk robot', source: 'text', model: 'trellis2', created_at: Date.now() / 1000 - 90000, demo: 'robot' },
  { id: 'd6', title: 'a stylized pine tree', source: 'image', model: 'triposg', created_at: Date.now() / 1000 - 180000, demo: 'tree' },
]

async function fakeRun(on: (p: Progress) => void, textFirst: boolean) {
  const stages = textFirst ? ['Painting the source image', ...STAGES] : STAGES
  const steps = 40
  for (let i = 0; i <= steps; i++) {
    on({ stage: stages[Math.min(stages.length - 1, Math.floor((i / steps) * stages.length))], progress: i / steps })
    await sleep(110)
  }
}

export const demoBackend: Backend = {
  demo: true,
  async models() {
    return DEMO_MODELS
  },
  async list() {
    return [...demoItems]
  },
  async uploadImage(file) {
    return { id: `img-${Date.now()}`, url: URL.createObjectURL(file) }
  },
  async fromImage(_id, url, s, on) {
    await fakeRun(on, false)
    const item: Item = {
      id: `d${Date.now()}`,
      title: 'Model from your image',
      source: 'image',
      model: s.modelId ?? 'trellis2',
      created_at: Date.now() / 1000,
      demo: shapeFor('', s.seed ?? Math.floor(Math.random() * 100)),
      sourceImage: url,
    }
    demoItems = [item, ...demoItems]
    return item
  },
  async fromText(prompt, s, on) {
    await fakeRun(on, true)
    const item: Item = {
      id: `d${Date.now()}`,
      title: prompt.trim(),
      source: 'text',
      model: s.modelId ?? 'trellis2',
      created_at: Date.now() / 1000,
      demo: shapeFor(prompt, s.seed ?? prompt.length),
    }
    demoItems = [item, ...demoItems]
    return item
  },
  async remove(id) {
    demoItems = demoItems.filter((i) => i.id !== id)
  },
}

/** Real server when it answers, demo otherwise (or when the address has ?demo). */
export async function pickBackend(): Promise<Backend> {
  if (new URLSearchParams(location.search).has('demo')) return demoBackend
  try {
    await api.health()
    return serverBackend
  } catch {
    return demoBackend
  }
}
