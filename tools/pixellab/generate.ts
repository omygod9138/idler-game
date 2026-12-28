// PixelLab art generator, free-quota only.
//
//   npm run art -- balance                  show your PixelLab balance (no generation)
//   npm run art -- plan [--id priest]       list the steps and their estimated cost (no API call)
//   npm run art -- run --id priest [--max 5]
//
// Needs PIXELLAB_TOKEN in the environment or in .env.local (gitignored).
// Writes src/assets/sprites/<id>/Idle/... and metadata.json in the shape src/render/art.ts loads.
// Progress is saved in tools/pixellab/.state/<id>.json, so a stopped run continues the next day.
// Ids of submitted jobs are saved too: an interrupted run collects the paid result, it does not submit again.
//
// Hard stops (checked before EVERY generation call):
//   - the account shows any paid credit balance  -> refuse to run (a call could draw on it)
//   - free generations left < cost of the next step
//   - generations spent in this run + next step > --max (default 5)
// After every call the balance is read again; if the paid balance moved, the run aborts.

import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { ART, COST, SHARED_STYLE, type ArtSpec } from './manifest.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../..')
const SPRITES = join(ROOT, 'src/assets/sprites')
const STATE_DIR = join(HERE, '.state')
const BASE_URL = (process.env.PIXELLAB_BASE_URL ?? 'https://api.pixellab.ai/v2').replace(/\/$/, '')
const POLL_MS = Number(process.env.PIXELLAB_POLL_MS ?? 5000)
const POLL_LIMIT_MS = 10 * 60 * 1000

// ---------- small helpers ----------

class Stop extends Error {}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : undefined
}

function loadToken(): string {
  if (process.env.PIXELLAB_TOKEN) return process.env.PIXELLAB_TOKEN
  const envFile = join(ROOT, '.env.local')
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*PIXELLAB_TOKEN\s*=\s*"?([^"\s]+)"?\s*$/)
      if (m) return m[1]!
    }
  }
  throw new Stop('PIXELLAB_TOKEN is not set. Put PIXELLAB_TOKEN=... in .env.local (it is gitignored).')
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

class HttpError extends Stop {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Buffer> {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: { Authorization: `Bearer ${loadToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = Buffer.from(await res.arrayBuffer())
  if (res.status === 402) throw new Stop(`PixelLab answered 402 (payment required) on ${path}. Free quota is used up. Stopped.`)
  if (!res.ok) throw new HttpError(res.status, `PixelLab ${method} ${path} failed: HTTP ${res.status} ${data.toString('utf8').slice(0, 500)}`)
  return data
}

async function api(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const text = (await request(method, path, body)).toString('utf8')
  return text ? JSON.parse(text) : {}
}

/** Read one file from a zip archive (stored or deflated entries). */
function unzipFile(zip: Buffer, match: RegExp): Buffer | undefined {
  const end = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
  if (end < 0) throw new Stop('The character export is not a zip file.')
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const nameLen = zip.readUInt16LE(at + 28)
    if (match.test(zip.toString('utf8', at + 46, at + 46 + nameLen))) {
      const local = zip.readUInt32LE(at + 42)
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
      const data = zip.subarray(from, from + zip.readUInt32LE(at + 20))
      return zip.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data
    }
    at += 46 + nameLen + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return undefined
}

// ---------- balance ----------

interface Balance { free?: number; paid?: number; raw: unknown }

/** Find the first number whose key path matches `re` (or follows the dotted override path). */
function findNumber(obj: unknown, re: RegExp, override?: string): number | undefined {
  if (override) {
    const v = override.split('.').reduce<any>((o, k) => (o == null ? o : o[k]), obj)
    return typeof v === 'number' ? v : undefined
  }
  const walk = (o: unknown, path: string): number | undefined => {
    if (typeof o === 'number' && re.test(path)) return o
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        const n = walk(v, path ? `${path}.${k}` : k)
        if (n !== undefined) return n
      }
    }
    return undefined
  }
  return walk(obj, '')
}

async function readBalance(): Promise<Balance> {
  const raw = await api('GET', '/balance')
  return {
    raw,
    // Answer: { credits: { usd }, subscription: { generations, total } }; `generations` = remaining. Override with PIXELLAB_FREE_PATH / PIXELLAB_PAID_PATH (dotted paths).
    free: findNumber(raw, /generation(?!.*used)/i, process.env.PIXELLAB_FREE_PATH),
    paid: findNumber(raw, /usd|credit|dollar/i, process.env.PIXELLAB_PAID_PATH),
  }
}

function checkBalance(b: Balance, nextCost: number) {
  if (b.free === undefined) {
    throw new Stop(
      'Could not read free generations from GET /balance. Raw answer:\n' + JSON.stringify(b.raw, null, 2) +
      '\nSet PIXELLAB_FREE_PATH (and PIXELLAB_PAID_PATH) to the right dotted paths and run again.',
    )
  }
  if ((b.paid ?? 0) > 0) {
    throw new Stop(`Your account shows a paid balance (${b.paid}). This script runs only on free generations. Stopped.`)
  }
  if (b.free < nextCost) {
    throw new Stop(`Free generations left: ${b.free}. Next step needs ${nextCost}. Stopped; run again when more free generations are available.`)
  }
}

// ---------- state + files ----------

interface State {
  still?: string
  clips: Record<string, string[]>
  spent: number
  /** submitted, not collected yet: character id, or job id per clip */
  pending?: { character?: string; clips?: Record<string, string> }
}

const statePath = (id: string) => join(STATE_DIR, `${id}.json`)
function loadState(id: string): State {
  return existsSync(statePath(id)) ? JSON.parse(readFileSync(statePath(id), 'utf8')) : { clips: {}, spent: 0 }
}
function saveState(id: string, s: State) {
  mkdirSync(STATE_DIR, { recursive: true })
  writeFileSync(statePath(id), JSON.stringify(s, null, 2))
}

function pngBytes(img: unknown): Buffer {
  const s = typeof img === 'string' ? img : (img as any)?.base64 ?? (img as any)?.image?.base64
  if (typeof s !== 'string') throw new Stop(`Unexpected image shape in PixelLab answer: ${JSON.stringify(img).slice(0, 200)}`)
  return Buffer.from(s.replace(/^data:image\/\w+;base64,/, ''), 'base64')
}

function writePng(rel: string, id: string, data: Buffer) {
  const file = join(SPRITES, id, rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}

/** metadata.json in the PixelLab export shape that src/render/art.ts and anim-preview.html read. */
function writeMetadata(spec: ArtSpec, s: State) {
  const animations: Record<string, { east: string[] }> = {}
  for (const c of spec.clips) if (s.clips[c.name]) animations[c.name] = { east: s.clips[c.name]! }
  const meta = {
    generator: { tool: 'tools/pixellab/generate.ts', description: spec.description, style: SHARED_STYLE },
    states: [{ folder: 'Idle', frames: { rotations: { east: s.still }, animations } }],
  }
  writeFileSync(join(SPRITES, spec.id, 'metadata.json'), JSON.stringify(meta, null, 2) + '\n')
}

function log(line: string) {
  mkdirSync(STATE_DIR, { recursive: true })
  appendFileSync(join(STATE_DIR, 'spend.log'), `${new Date().toISOString()} ${line}\n`)
  console.log(line)
}

// ---------- steps ----------

interface Step {
  label: string
  cost: number
  done: (s: State) => boolean
  /** already submitted: `run` only collects the result and costs nothing */
  submitted: (s: State) => boolean
  run: (s: State) => Promise<void>
}

/** Call `check` until it returns a value. */
async function poll<T>(what: string, check: () => Promise<T | undefined>): Promise<T> {
  const started = Date.now()
  for (;;) {
    const v = await check()
    if (v !== undefined) return v
    if (Date.now() - started > POLL_LIMIT_MS) throw new Stop(`${what} is still running after 10 minutes. Run again later to collect it.`)
    await sleep(POLL_MS)
  }
}

function steps(spec: ArtSpec): Step[] {
  const create: Step = {
    label: `${spec.id}: create character (east still)`,
    cost: COST.createCharacter,
    done: (s) => !!s.still,
    submitted: (s) => !!s.pending?.character,
    run: async (s) => {
      if (!s.pending?.character) {
        const r = await api('POST', '/create-character-v3', {
          name: spec.id,
          description: `${spec.description}, ${SHARED_STYLE}`,
          image_size: { width: spec.size, height: spec.size },
          view: 'side',
        })
        if (!r?.character_id) throw new Stop(`No character_id in the answer: ${JSON.stringify(r).slice(0, 300)}`)
        s.pending = { ...s.pending, character: r.character_id }
        saveState(spec.id, s)
      }
      const id = s.pending!.character!
      await poll(`Character ${id}`, async () => {
        const c = await api('GET', `/characters/${id}`)
        if (c.status === 'failed') {
          delete s.pending!.character
          saveState(spec.id, s)
          throw new Stop(`Character ${id} failed. Run again to submit a new one.`)
        }
        return c.status === 'completed' ? true : undefined
      })
      // The zip comes from the API host; rotation_urls point to a separate file host.
      const east = unzipFile(await request('GET', `/characters/${id}/zip`), /(^|\/)rotations\/east\.png$/)
      if (!east) throw new Stop(`No east image in the export of character ${id}.`)
      const rel = 'Idle/rotations/east.png'
      writePng(rel, spec.id, east)
      s.still = rel
      delete s.pending!.character
    },
  }
  const clips: Step[] = spec.clips.map((c) => ({
    label: `${spec.id}: animate "${c.name}" (${c.frames} frames)`,
    cost: COST.animate,
    done: (s) => !!s.clips[c.name],
    submitted: (s) => !!s.pending?.clips?.[c.name],
    run: async (s) => {
      if (!s.pending?.clips?.[c.name]) {
        const first = readFileSync(join(SPRITES, spec.id, s.still!)).toString('base64')
        const job = await api('POST', '/animate-with-text-v3', {
          first_frame: { type: 'base64', base64: first, format: 'png' },
          action: c.action,
          frame_count: c.frames,
          no_background: true,
        })
        if (!job?.background_job_id) throw new Stop(`No background_job_id in the answer: ${JSON.stringify(job).slice(0, 300)}`)
        s.pending = { ...s.pending, clips: { ...s.pending?.clips, [c.name]: job.background_job_id } }
        saveState(spec.id, s)
      }
      const id = s.pending!.clips![c.name]!
      const forget = () => {
        delete s.pending!.clips![c.name]
        saveState(spec.id, s)
      }
      const imgs = await poll<unknown[]>(`Job ${id}`, async () => {
        let j: any
        try {
          j = await api('GET', `/background-jobs/${id}`)
        } catch (e) {
          if (!(e instanceof HttpError) || e.status !== 404) throw e
          forget()
          throw new Stop(`PixelLab no longer has job ${id}. Run again to submit a new one.`)
        }
        if (j.status === 'failed') {
          forget()
          throw new Stop(`Animation job failed: ${JSON.stringify(j.last_response?.detail ?? j).slice(0, 300)}`)
        }
        return j.status === 'completed' ? (j.last_response?.images ?? []) : undefined
      })
      if (!imgs.length) throw new Stop(`Job ${id} finished with no frames.`)
      s.clips[c.name] = imgs.map((img, i) => {
        const rel = `Idle/animations/${c.name}/east/frame_${String(i).padStart(3, '0')}.png`
        writePng(rel, spec.id, pngBytes(img))
        return rel
      })
      delete s.pending!.clips![c.name]
    },
  }))
  return [create, ...clips]
}

function pickSpecs(): ArtSpec[] {
  const id = arg('id')
  const list = id ? ART.filter((a) => a.id === id) : ART
  if (!list.length) throw new Stop(`No manifest entry "${id}". Known: ${ART.map((a) => a.id).join(', ')}`)
  return list
}

// ---------- commands ----------

async function cmdBalance() {
  const b = await readBalance()
  console.log(JSON.stringify(b.raw, null, 2))
  console.log(`\nRead as: free generations = ${b.free ?? '?'}, paid balance = ${b.paid ?? '?'}`)
}

function cmdPlan() {
  let total = 0
  for (const spec of pickSpecs()) {
    const s = loadState(spec.id)
    for (const st of steps(spec)) {
      const left = !st.done(s)
      if (left) total += st.cost
      console.log(`${left ? '[ ]' : '[x]'} ${st.label}  ~${st.cost} gen`)
    }
  }
  console.log(`\nEstimated generations still needed: ${total}`)
}

async function cmdRun() {
  const max = Number(arg('max') ?? 5)
  const specs = pickSpecs()
  if (specs.length !== 1) throw new Stop('Pass --id <art id> to run one unit at a time.')
  const spec = specs[0]!
  const s = loadState(spec.id)
  let spentThisRun = 0
  for (const st of steps(spec)) {
    if (st.done(s)) continue
    const cost = st.submitted(s) ? 0 : st.cost
    if (spentThisRun + cost > max) throw new Stop(`Run limit reached (--max ${max}). Stopped before: ${st.label}`)
    const before = await readBalance()
    if (cost > 0) checkBalance(before, cost)
    console.log(`→ ${st.label} (free left: ${before.free})`)
    await st.run(s)
    const after = await readBalance()
    const used = (before.free ?? 0) - (after.free ?? 0)
    spentThisRun += Math.max(used, cost)
    s.spent += used
    saveState(spec.id, s)
    writeMetadata(spec, s)
    log(`${st.label}: used ${used} free generation(s), ${after.free} left`)
    if ((after.paid ?? 0) !== (before.paid ?? 0)) throw new Stop(`Paid balance changed (${before.paid} → ${after.paid}). Aborted.`)
  }
  console.log(`\n${spec.id} is complete. Next: add  ${spec.id}: { id: '${spec.id}' }  to ART in src/render/art.ts,`)
  console.log(`and '${spec.id}' to ALL in anim-preview.html, then check the clips at /anim-preview.html.`)
}

const cmd = process.argv[2]
try {
  if (cmd === 'balance') await cmdBalance()
  else if (cmd === 'plan') cmdPlan()
  else if (cmd === 'run') await cmdRun()
  else console.log('Usage: npm run art -- balance | plan [--id ID] | run --id ID [--max N]')
} catch (e) {
  if (e instanceof Stop) {
    console.error(`\nSTOP: ${e.message}`)
    process.exitCode = 1
  } else throw e
}
