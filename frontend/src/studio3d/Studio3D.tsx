import { useEffect, useMemo, useRef, useState } from 'react'
import { pickBackend, type Backend, type Item, type ModelChoice, type Settings, type Source } from './backend'
import { demoThumb, Viewer3D, type RenderMode, type Stats, type ViewerHandle } from './Viewer3D'
import { t } from '../i18n'
import './studio3d.css'

interface Task {
  id: string
  title: string
  source: Source
  stage: string
  progress: number
  error?: string
  image?: string | null
}

const EXAMPLES = [
  'a carved wooden owl on a branch',
  'a sci-fi supply crate with handles',
  'a ceramic teapot with a bamboo handle',
  'a cute desk robot with round eyes',
  'a low-poly treasure chest',
]

const MODES: { id: RenderMode; label: string }[] = [
  { id: 'textured', label: t('Texturiert', 'Textured') },
  { id: 'clay', label: t('Ton', 'Clay') },
  { id: 'wireframe', label: t('Drahtgitter', 'Wireframe') },
  { id: 'normals', label: t('Normalen', 'Normals') },
]

function ago(ts: number) {
  const s = Date.now() / 1000 - ts
  if (s < 60) return t('gerade eben', 'just now')
  if (s < 3600) return t(`vor ${Math.floor(s / 60)} Min.`, `${Math.floor(s / 60)} min ago`)
  if (s < 86400) return t(`vor ${Math.floor(s / 3600)} Std.`, `${Math.floor(s / 3600)} h ago`)
  return t(`vor ${Math.floor(s / 86400)} T.`, `${Math.floor(s / 86400)} d ago`)
}

const fmt = (n: number) => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n)

function Logo() {
  return (
    <svg className="s3-logo" viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="s3g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9be15d" />
          <stop offset="1" stopColor="#2fd3c6" />
        </linearGradient>
      </defs>
      <path d="M16 2 28 9v14L16 30 4 23V9z" fill="none" stroke="url(#s3g)" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M16 2v28M4 9l12 7 12-7" fill="none" stroke="url(#s3g)" strokeWidth="1.6" strokeLinejoin="round" opacity=".7" />
    </svg>
  )
}

export function Studio3D({ embedded = false }: { embedded?: boolean }) {
  const [backend, setBackend] = useState<Backend | null>(null)
  const [models, setModels] = useState<ModelChoice[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [selected, setSelected] = useState<Item | null>(null)
  const [tasks, setTasks] = useState<Task[]>([])

  const [source, setSource] = useState<Source>('text')
  const [prompt, setPrompt] = useState('')
  const [image, setImage] = useState<{ id: string; url: string; name: string } | null>(null)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [settings, setSettings] = useState<Settings>({
    modelId: null, faces: null, seed: null, removeBackground: true, projectFront: false, textureSize: 2048,
  })
  const [error, setError] = useState<string | null>(null)

  const [mode, setMode] = useState<RenderMode>('textured')
  const [grid, setGrid] = useState(true)
  const [autoRotate, setAutoRotate] = useState(true)
  const [stats, setStats] = useState<Stats | null>(null)
  const [viewError, setViewError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | Source>('all')
  const viewer = useRef<ViewerHandle>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    pickBackend().then(async (b) => {
      setBackend(b)
      const [ms, list] = await Promise.all([b.models().catch(() => []), b.list().catch(() => [])])
      setModels(ms)
      const first = ms.find((m) => m.ready && m.textured) ?? ms.find((m) => m.ready)
      setSettings((s) => ({ ...s, modelId: first?.id ?? null }))
      setItems(list)
      setSelected(list[0] ?? null)
    })
  }, [])

  const model = models.find((m) => m.id === settings.modelId)
  const canGo = !!backend && (source === 'text' ? prompt.trim().length > 2 : !!image) && (!models.length || !!model?.ready)

  const pickFile = async (f: File | undefined) => {
    if (!f || !backend) return
    if (!f.type.startsWith('image/')) { setError(t('Bitte eine Bilddatei wählen (PNG, JPG oder WebP).', 'Please choose an image file (PNG, JPG or WebP).')); return }
    setError(null)
    setUploading(true)
    try {
      const up = await backend.uploadImage(f)
      setImage({ ...up, name: f.name })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setUploading(false)
    }
  }

  const generate = async () => {
    if (!backend || !canGo) return
    setError(null)
    const id = `t${Date.now()}`
    const title = source === 'text' ? prompt.trim() : image!.name
    const task: Task = { id, title, source, stage: 'Queued', progress: 0, image: source === 'image' ? image!.url : null }
    setTasks((ts) => [task, ...ts])
    const on = (p: { stage: string; progress: number }) =>
      setTasks((ts) => ts.map((tk) => (tk.id === id ? { ...tk, ...p } : tk)))
    try {
      const item = source === 'text'
        ? await backend.fromText(prompt, settings, on)
        : await backend.fromImage(image!.id, image!.url, settings, on)
      setItems((xs) => [item, ...xs.filter((x) => x.id !== item.id)])
      setSelected(item)
      setTasks((ts) => ts.filter((tk) => tk.id !== id))
    } catch (e) {
      setTasks((ts) => ts.map((tk) => (tk.id === id ? { ...tk, error: e instanceof Error ? e.message : String(e) } : tk)))
    }
  }

  const [confirmItem, setConfirmItem] = useState<Item | null>(null)
  const remove = async (it: Item) => {
    if (!backend) return
    setConfirmItem(null)
    try {
      await backend.remove(it.id)
      setItems((xs) => xs.filter((x) => x.id !== it.id))
      if (selected?.id === it.id) setSelected(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const shown = useMemo(() => items.filter((i) =>
    (filter === 'all' || i.source === filter) && (!query || i.title.toLowerCase().includes(query.toLowerCase()))), [items, filter, query])

  const thumbOf = (i: Item) => i.thumb ?? (i.demo ? demoThumb(i.demo) : i.sourceImage ?? null)

  const download = () => {
    if (!selected?.url) return
    const a = document.createElement('a')
    a.href = selected.url
    a.download = `${selected.title.slice(0, 40).replace(/[^\w-]+/g, '_') || 'model'}.glb`
    a.click()
  }
  const shot = () => {
    const url = viewer.current?.screenshot()
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = 'nvai-3d-view.png'
    a.click()
  }

  const activeTask = tasks.find((tk) => !tk.error)

  return (
    <div className={embedded ? 's3 s3-embedded' : 's3'}>
      {!embedded && (
        <header className="s3-top">
          <div className="s3-brand"><Logo /><span>NVAI-open</span><em>3D Studio</em></div>
          <nav className="s3-nav">
            <a className="on">{t('Erstellen', 'Create')}</a>
            <a href="#library" onClick={(e) => { e.preventDefault(); document.querySelector('.s3-gallery')?.scrollIntoView() }}>{t('Meine Modelle', 'My models')}</a>
          </nav>
          <div className="s3-top-right">
            {backend?.demo
              ? <span className="s3-pill warn" title={t('Der NVAI-open-Server antwortet nicht, die Modelle werden im Browser simuliert.', "The NVAI-open server isn't answering, so models are simulated in the browser.")}>{t('Demo-Modus', 'Demo mode')}</span>
              : backend && <span className="s3-pill ok">● {t('Lokale GPU', 'Local GPU')}</span>}
          </div>
        </header>
      )}

      <div className="s3-body">
        {/* ------------------------------------------------------------ create */}
        <aside className="s3-create">
          <div className="s3-seg">
            <button className={source === 'text' ? 'on' : ''} onClick={() => setSource('text')}>{t('Text zu 3D', 'Text to 3D')}</button>
            <button className={source === 'image' ? 'on' : ''} onClick={() => setSource('image')}>{t('Bild zu 3D', 'Image to 3D')}</button>
          </div>

          {source === 'text' ? (
            <div className="s3-field">
              <label>{t('Objekt beschreiben', 'Describe your object')}</label>
              <div className="s3-prompt">
                <textarea value={prompt} maxLength={600} placeholder={t('Ein einzelnes Objekt, z. B. eine Steampunk-Laterne aus Messing mit Glasscheiben', 'A single object, e.g. a brass steampunk lantern with glass panels')}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) generate() }} />
                <span className="s3-count">{prompt.length}/600</span>
              </div>
              <div className="s3-chips">
                {EXAMPLES.map((x) => <button key={x} onClick={() => setPrompt(x)}>{x}</button>)}
              </div>
              <p className="s3-hint">{t('Aus dem Prompt wird zuerst ein sauberes Produktfoto, dann ein Mesh.', 'The prompt first becomes a clean product-shot image, then a mesh.')}</p>
            </div>
          ) : (
            <div className="s3-field">
              <label>{t('Vorlagenbild', 'Reference image')}</label>
              <div
                className={`s3-drop${dragOver ? ' over' : ''}${image ? ' has' : ''}`}
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => { e.preventDefault(); setDragOver(false); pickFile(e.dataTransfer.files[0]) }}
              >
                {image ? (
                  <>
                    <img src={image.url} alt="" />
                    <button className="s3-x" title={t('Entfernen', 'Remove')} onClick={(e) => { e.stopPropagation(); setImage(null) }}>✕</button>
                  </>
                ) : uploading ? <span>{t('Lädt hoch …', 'Uploading…')}</span> : (
                  <>
                    <div className="s3-drop-icon">⇪</div>
                    <strong>{t('Bild hierher ziehen oder klicken', 'Drop an image or click to upload')}</strong>
                    <span>{t('PNG, JPG oder WebP · ein Objekt, ruhiger Hintergrund wirkt am besten', 'PNG, JPG or WebP · one object, plain background works best')}</span>
                  </>
                )}
              </div>
              <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => pickFile(e.target.files?.[0])} />
            </div>
          )}

          <div className="s3-field">
            <label>{t('Modell', 'Model')}</label>
            <div className="s3-models">
              {models.length === 0 && <p className="s3-hint">{t('Keine 3D-Modelle gefunden. TRELLIS.2 oder TripoSG unter „Modelle“ hinzufügen.', 'No 3D models found. Add TRELLIS.2 or TripoSG under Models.')}</p>}
              {models.map((m) => (
                <button key={m.id} disabled={!m.ready}
                  className={`s3-model${settings.modelId === m.id ? ' on' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, modelId: m.id }))}>
                  <span className="s3-model-name">{m.name}</span>
                  <span className={`s3-tag ${m.textured ? 'tex' : ''}`}>{m.textured ? t('Texturiert', 'Textured') : t('Nur Form', 'Shape only')}</span>
                  <span className="s3-model-note">{m.note}{m.vram_gb ? ` · ~${m.vram_gb} GB VRAM` : ''}</span>
                </button>
              ))}
            </div>
          </div>

          <details className="s3-adv">
            <summary>{t('Erweiterte Einstellungen', 'Advanced settings')}</summary>
            <div className="s3-row">
              <label>{t('Max. Flächen', 'Max faces')}</label>
              <select value={settings.faces ?? ''} onChange={(e) => setSettings((s) => ({ ...s, faces: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">{t('Automatisch', 'Auto')}</option>
                <option value="10000">10k · game prop</option>
                <option value="50000">50k</option>
                <option value="100000">100k</option>
                <option value="300000">300k · detailed</option>
              </select>
            </div>
            {model?.textured !== false && (
              <div className="s3-row">
                <label>{t('Texturgröße', 'Texture size')}</label>
                <select value={settings.textureSize} onChange={(e) => setSettings((s) => ({ ...s, textureSize: Number(e.target.value) as Settings['textureSize'] }))}>
                  <option value={1024}>1K</option><option value={2048}>2K</option><option value={4096}>4K</option>
                </select>
              </div>
            )}
            <div className="s3-row">
              <label>Seed</label>
              <input type="number" placeholder={t('Zufall', 'Random')} value={settings.seed ?? ''}
                onChange={(e) => setSettings((s) => ({ ...s, seed: e.target.value ? Number(e.target.value) : null }))} />
            </div>
            <label className="s3-check">
              <input type="checkbox" checked={settings.removeBackground} onChange={(e) => setSettings((s) => ({ ...s, removeBackground: e.target.checked }))} />
              {t('Erst den Hintergrund entfernen', 'Remove background first')}
            </label>
            <label className="s3-check">
              <input type="checkbox" checked={settings.projectFront} onChange={(e) => setSettings((s) => ({ ...s, projectFront: e.target.checked }))} />
              {t('Bild auf die Vorderseite projizieren', 'Project the image onto the front')}
            </label>
          </details>

          {error && <div className="s3-error">{error}</div>}

          <button className="s3-go" disabled={!canGo} onClick={generate}>
            <span>✦ {t('3D-Modell erzeugen', 'Generate 3D model')}</span>
            <small>{model ? model.name : t('Kein Modell gewählt', 'No model selected')}</small>
          </button>

          {tasks.length > 0 && (
            <div className="s3-tasks">
              <div className="s3-sub">{t('Warteschlange', 'Queue')}</div>
              {tasks.map((tk) => (
                <div key={tk.id} className={`s3-task${tk.error ? ' err' : ''}`}>
                  <div className="s3-task-head">
                    <span className="s3-task-title">{tk.title}</span>
                    {tk.error
                      ? <button className="s3-link" onClick={() => setTasks((ts) => ts.filter((x) => x.id !== tk.id))}>{t('Ausblenden', 'Dismiss')}</button>
                      : <span>{Math.round(tk.progress * 100)}%</span>}
                  </div>
                  {tk.error ? <div className="s3-task-stage">{tk.error}</div> : (
                    <>
                      <div className="s3-bar"><i style={{ width: `${tk.progress * 100}%` }} /></div>
                      <div className="s3-task-stage">{tk.stage}</div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* ------------------------------------------------------------ viewer */}
        <section className="s3-stage">
          <Viewer3D ref={viewer} url={selected?.url} demo={selected?.demo} mode={mode} grid={grid} autoRotate={autoRotate}
            onStats={setStats} onError={setViewError} onLoading={setLoading} />

          {!selected && !activeTask && (
            <div className="s3-empty">
              <Logo />
              <h1>{t('Aus Worten oder einem Bild wird ein 3D-Modell', 'Turn words or a picture into a 3D model')}</h1>
              <p>{t('Links ein Objekt beschreiben oder ein Bild ablegen. Die Modelle erscheinen rechts, zum Ansehen und als GLB für Blender, Unity oder jede Engine.', 'Describe an object or drop an image on the left. Your models appear on the right, ready to view and download as GLB for Blender, Unity or any engine.')}</p>
            </div>
          )}

          {activeTask && (
            <div className="s3-gen">
              <div className="s3-ring" style={{ ['--p' as any]: activeTask.progress }}>
                <span>{Math.round(activeTask.progress * 100)}%</span>
              </div>
              <div>
                <strong>{activeTask.stage}</strong>
                <span>{activeTask.title}</span>
              </div>
            </div>
          )}

          {selected && (
            <div className="s3-info">
              <h2>{selected.title}</h2>
              <span>{selected.source === 'text' ? t('Text zu 3D', 'Text to 3D') : t('Bild zu 3D', 'Image to 3D')} · {selected.model} · {ago(selected.created_at)}</span>
            </div>
          )}

          {stats && (
            <div className="s3-stats">
              <div><b>{fmt(stats.triangles)}</b><span>{t('Dreiecke', 'Triangles')}</span></div>
              <div><b>{fmt(stats.vertices)}</b><span>{t('Punkte', 'Vertices')}</span></div>
              <div><b>{stats.meshes}</b><span>{t('Meshes', 'Meshes')}</span></div>
            </div>
          )}

          {(loading || viewError) && <div className="s3-viewmsg">{loading ? t('Modell lädt …', 'Loading model…') : viewError}</div>}

          {selected?.sourceImage && (
            <img className="s3-srcimg" src={selected.sourceImage} alt={t('Quellbild', 'Source image')} title={t('Quellbild', 'Source image')} />
          )}

          <div className="s3-toolbar">
            <div className="s3-modes">
              {MODES.map((m) => (
                <button key={m.id} className={mode === m.id ? 'on' : ''} onClick={() => setMode(m.id)}>{m.label}</button>
              ))}
            </div>
            <span className="s3-sep" />
            <button className={`s3-icon${grid ? ' on' : ''}`} title={t('Raster', 'Grid')} onClick={() => setGrid(!grid)}>▦</button>
            <button className={`s3-icon${autoRotate ? ' on' : ''}`} title={t('Automatisch drehen', 'Auto-rotate')} onClick={() => setAutoRotate(!autoRotate)}>⟳</button>
            <button className="s3-icon" title={t('Ansicht zurücksetzen', 'Reset view')} onClick={() => viewer.current?.resetView()}>⌖</button>
            <button className="s3-icon" title={t('Bildschirmfoto', 'Screenshot')} onClick={shot}>◉</button>
            <span className="s3-sep" />
            <button className="s3-dl" disabled={!selected?.url} title={selected?.demo ? t('Demo-Modelle haben keine Datei', 'Demo models have no file') : t('GLB herunterladen', 'Download GLB')} onClick={download}>↓ GLB</button>
          </div>
        </section>

        {/* ------------------------------------------------------------ gallery */}
        <aside className="s3-gallery" id="library">
          <div className="s3-gal-head">
            <h3>{t('Meine Modelle', 'My models')} <span>{items.length}</span></h3>
          </div>
          <input className="s3-search" placeholder={t('Modelle suchen', 'Search models')} value={query} onChange={(e) => setQuery(e.target.value)} />
          <div className="s3-filter">
            {(['all', 'text', 'image'] as const).map((f) => (
              <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
                {f === 'all' ? t('Alle', 'All') : f === 'text' ? t('Aus Text', 'From text') : t('Aus Bild', 'From image')}
              </button>
            ))}
          </div>
          <div className="s3-grid">
            {tasks.filter((tk) => !tk.error).map((tk) => (
              <div key={tk.id} className="s3-card pending">
                <div className="s3-thumb"><div className="s3-shimmer" /><span>{Math.round(tk.progress * 100)}%</span></div>
                <div className="s3-card-title">{tk.title}</div>
              </div>
            ))}
            {shown.map((i) => {
              const th = thumbOf(i)
              return (
                <div key={i.id} className={`s3-card${selected?.id === i.id ? ' on' : ''}`} onClick={() => setSelected(i)}>
                  <div className="s3-thumb">
                    {th ? <img src={th} alt="" loading="lazy" /> : <span className="s3-noimg">◈</span>}
                    <span className={`s3-src ${i.source}`}>{i.source === 'text' ? 'T' : 'I'}</span>
                    <button className="s3-del" title={t('Löschen', 'Delete')} onClick={(e) => { e.stopPropagation(); setConfirmItem(i) }}>✕</button>
                  </div>
                  <div className="s3-card-title" title={i.title}>{i.title}</div>
                  <div className="s3-card-meta">{ago(i.created_at)}</div>
                </div>
              )
            })}
            {shown.length === 0 && tasks.length === 0 && <p className="s3-hint">{t('Noch keine Modelle.', 'No models yet.')}</p>}
          </div>
        </aside>
      </div>

      {confirmItem && (
        <div className="s3-modal" role="dialog" aria-modal="true" onClick={() => setConfirmItem(null)}
          onKeyDown={(e) => { if (e.key === 'Escape') setConfirmItem(null) }}>
          <div className="s3-modal-box" onClick={(e) => e.stopPropagation()}>
            <h3>{t('Modell löschen?', 'Delete this model?')}</h3>
            <p>{t(`„${confirmItem.title}“ und seine GLB-Datei werden entfernt.`, `“${confirmItem.title}” and its GLB file will be removed.`)}</p>
            <div className="s3-modal-actions">
              <button autoFocus onClick={() => setConfirmItem(null)}>{t('Abbrechen', 'Cancel')}</button>
              <button className="danger" onClick={() => remove(confirmItem)}>{t('Löschen', 'Delete')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

