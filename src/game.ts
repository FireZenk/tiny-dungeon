import { drawText, drawTextCentered, textWidth } from './engine/font'
import { GameLoop } from './engine/loop'
import { Input, SLOT_ACTIONS } from './engine/input'
import { clamp, easeOutQuad, lerp } from './engine/math'
import { Screen, VIEW_H, VIEW_W } from './engine/screen'
import { Sfx } from './engine/sfx'
import { Floaters } from './gfx/floaters'
import { Fog } from './gfx/fog'
import { FLASH_TIME, Particles, Shake } from './gfx/juice'
import { HealthBar } from './gfx/health'
import { drawHudIcon, drawPanel, drawVignette } from './gfx/hud'
import { drawIcon, drawItem, ITEM_LOOKS } from './gfx/items'
import { Lighting } from './gfx/lighting'
import { type Blow, GORE, MonsterView } from './gfx/monsters'
import { TileRenderer } from './gfx/renderer'
import { drawGameOver, drawTitle, GAME_OVER_READY, rowsShown } from './gfx/screens'
import { BUMP_TIME, drawSprite, IMPACT_TIME, lungeOffset, SPRITE_X, SPRITE_Y, STEP_TIME } from './gfx/sprites'
import { TILE, Tileset } from './gfx/tileset'
import { PALETTE } from './palette'
import { generateDungeon, randomSeed } from './world/bsp'
import type { Hit } from './world/combat'
import { danger, floorName, floorSeed } from './world/depth'
import { Floor } from './world/floor'
import type { Intent } from './world/hero'
import { type Item, type ItemKind, ITEMS, PACK_SLOTS } from './world/items'
import type { MonsterKind } from './world/monsters'
import { loadBest, type RunResult, submitRun } from './world/records'
import { T } from './world/tilemap'
import { TurnScheduler } from './world/turns'

const CAMERA_LAG = 8 // higher = snappier follow
const REPEAT_DELAY = 0.2 // hold a key this long and the hero keeps walking
const WAIT_FX_TIME = 0.7
const BLOW_GAP = 0.08 // between attackers, so a mob's hits can be told apart
const SIGHT_RADIUS = 8 // tiles the hero can see in the dark
const TOAST_TIME = 2.4 // seconds a message stays up (the last 0.5 fading)
const TITLE_DRIFT = 0.05 // radians per second of the title screen's slow pan
const LOW_HP = 0.3 // fraction of max HP where the bar blinks and the edges bleed

// Going down the stairs: the step lands, the world fades to black, the floor
// name holds for a beat, then the new floor fades in.
const DESCENT_FADE = 0.45
const DESCENT_HOLD = 0.9
const DESCENT_SWAP = STEP_TIME + DESCENT_FADE
const DESCENT_END = DESCENT_SWAP + DESCENT_HOLD + DESCENT_FADE

// Screen-shake trauma per kind of impact (0 to 1, felt as its square).
const SHAKE_BUMP = 0.12
const SHAKE_HIT = 0.2
const SHAKE_CRIT = 0.38
const SHAKE_KILL = 0.32
const SHAKE_HURT = 0.3
const SHAKE_DEATH = 0.7

const SPARKS = [PALETTE.flame, PALETTE.ember, PALETTE.bone] as const
const DUST = [PALETTE.stoneEdge, PALETTE.iron, PALETTE.boneShade] as const
const HERO_BLOOD = [PALETTE.blood, PALETTE.wound, PALETTE.blood] as const
const SWIFT_TRAIL = [PALETTE.sky, PALETTE.skyLight] as const

/** Tween currently playing on the hero sprite. Logic is already resolved. */
type HeroAnim =
  | { kind: 'step'; fromX: number; fromY: number; t: number }
  | { kind: 'bump'; dx: number; dy: number; t: number }
  | { kind: 'rest'; t: number }

// 8×8 placeholder hero: a hooded wanderer. '.' transparent, letters index COLORS.
const HERO_SPRITE = [
  '..hhhh..',
  '.hhhhhh.',
  '.hsffsh.',
  '.hffffh.',
  '..cccc..',
  '.cccccc.',
  '.c.cc.c.',
  '..b..b..',
]
const HERO_COLORS: Record<string, string> = {
  h: '#5b4a7a',
  s: '#0d0b14',
  f: '#e8c39e',
  c: '#8a3b52',
  b: '#3a2f22',
}

// What's left of the hero once their HP run out.
const GRAVE_SPRITE = [
  '..ssss..',
  '.sSSSSs.',
  '.sSddSs.',
  '.sSSSSs.',
  '.sSddSs.',
  '.sSSSSs.',
  '.sSSSSs.',
  'mmsmmsmm',
]
const GRAVE_COLORS: Record<string, string> = {
  s: PALETTE.iron,
  S: PALETTE.boneShade,
  d: PALETTE.stoneEdge,
  m: PALETTE.moss,
}

interface Vec {
  x: number
  y: number
}

/** The title card over a drifting dungeon, or an actual run (alive or dead). */
type Scene = 'title' | 'play'

export class Game {
  private readonly screen: Screen
  private readonly input = new Input()
  private readonly loop: GameLoop
  private readonly tileset = new Tileset()
  private readonly tiles = new TileRenderer(this.tileset)
  private readonly lighting = new Lighting()
  private readonly fog = new Fog()
  private readonly floaters = new Floaters()
  private readonly shake = new Shake()
  private readonly particles = new Particles()
  private readonly sfx = new Sfx()
  private scene: Scene = 'title'
  private titleTime = 0

  private readonly turns = new TurnScheduler()
  private floor!: Floor
  private monsters: MonsterView[] = []
  private health!: HealthBar
  private anim: HeroAnim | null = null
  private buffered: Intent | null = null
  private holdTime = 0
  private holdBlocked = false
  private waitFx = 0
  private deathFx = 0 // seconds since the hero visibly fell
  private heroFlash: number[] = [] // seconds since each blow on the hero (negative: incoming)
  private toast: { text: string; color: string; t: number } | null = null
  /** Seed of the whole run: every floor below is derived from it. */
  private runSeed = 0
  /** Seconds into a trip down the stairs, or null while on solid ground. */
  private descent: number | null = null
  private stairsSpotted = false
  /** Whatever landed the last blow on the hero. */
  private killer: MonsterKind | null = null
  /** The run as it ended, once the hero has visibly fallen. */
  private result: RunResult | null = null
  private best: RunResult | null = loadBest()
  private newBest = false

  // Previous and current pixel state, interpolated on render.
  private prev: Vec = { x: 0, y: 0 }
  private heroPx: Vec = { x: 0, y: 0 }
  private prevCam: Vec = { x: 0, y: 0 }
  private cam: Vec = { x: 0, y: 0 }
  private time = 0
  private flicker = 1
  private showDebug = false
  private showTileset = false
  private showMap = false
  private revealed = false // cheat: no fog, full minimap

  constructor(parent: HTMLElement) {
    this.screen = new Screen(parent)
    this.newRun(seedFromUrl() ?? randomSeed())
    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: (alpha) => this.render(alpha),
    })

    // Auto-pause when the tab or window loses focus.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.loop.paused = true
    })
    window.addEventListener('blur', () => (this.loop.paused = true))
  }

  start() {
    this.loop.start()
  }

  private get dungeon() {
    return this.floor.dungeon
  }

  private get map() {
    return this.floor.map
  }

  private get hero() {
    return this.floor.hero
  }

  private get vision() {
    return this.floor.vision
  }

  private get depth() {
    return this.floor.depth
  }

  /** A whole new descent from floor 1, with a fresh hero. */
  private newRun(seed: number) {
    this.runSeed = seed
    this.killer = null
    this.result = null
    this.newBest = false
    this.turns.clear()
    this.enterFloor(1)
    // Shareable: the URL hash always holds the run's seed.
    history.replaceState(null, '', `#${seedLabel(seed)}`)
  }

  /** Off the title card (or a grave) and into the dungeon. */
  private play(seed: number) {
    if (this.scene === 'play' || seed !== this.runSeed) this.newRun(seed)
    this.scene = 'play'
    this.holdBlocked = true // the key that started the run is not a first step
    this.sfx.play('start')
    this.say(`FLOOR 1 - ${floorName(1)}`, PALETTE.ember)
  }

  /**
   * Title screen: the first floor, fully lit, drifts slowly under the logo. The
   * camera eases back onto the hero when the run starts.
   */
  private updateTitle(dt: number) {
    const { input } = this
    this.titleTime += dt
    if (input.pressed('confirm') || input.pressed('wait')) this.play(this.runSeed)
    else if (input.pressed('regen')) {
      this.newRun(randomSeed())
      this.sfx.play('select')
    }
    const a = this.titleTime * TITLE_DRIFT * Math.PI * 2
    const spanX = Math.max(0, this.map.w * TILE - VIEW_W) / 2
    const spanY = Math.max(0, this.map.h * TILE - VIEW_H) / 2
    const target = { x: spanX + Math.sin(a) * spanX * 0.8, y: spanY + Math.sin(a * 0.7 + 1) * spanY * 0.8 }
    const k = Math.min(1, dt * 1.5)
    this.cam.x += (target.x - this.cam.x) * k
    this.cam.y += (target.y - this.cam.y) * k
  }

  /**
   * Bake floor `depth` of the run, drop everyone in and snap the camera. Below
   * floor 1 the current hero walks in with everything they carry.
   */
  private enterFloor(depth: number) {
    const { w, h } = danger(depth)
    const dungeon = generateDungeon(floorSeed(this.runSeed, depth), { w, h })
    this.floor = new Floor(dungeon, SIGHT_RADIUS, depth, depth > 1 ? this.hero : null)
    this.monsters = this.floor.monsters.map((m) => new MonsterView(m))
    this.health = new HealthBar(this.hero)
    this.floaters.clear()
    this.shake.clear()
    this.particles.clear()
    this.heroFlash = []
    this.toast = null
    this.tiles.setMap(dungeon.map)
    this.fog.reset(this.vision)
    this.turns.clear(false)
    this.turns.add(this.hero)
    for (const m of this.floor.monsters) this.turns.add(m)
    this.anim = null
    this.buffered = null
    this.waitFx = 0
    this.deathFx = 0
    this.descent = null
    this.stairsSpotted = false
    this.heroPx = { x: this.hero.x * TILE, y: this.hero.y * TILE }
    this.prev = { ...this.heroPx }
    this.cam = this.cameraTarget()
    this.prevCam = { ...this.cam }
  }

  /**
   * Play out a trip down the stairs. The new floor is swapped in while the
   * screen is black; a parting blow that kills the hero calls the trip off.
   */
  private updateDescent(dt: number) {
    if (this.descent === null) return
    if (this.hero.dead) {
      this.descent = null
      return
    }
    const before = this.descent
    this.descent += dt
    if (before < DESCENT_SWAP && this.descent >= DESCENT_SWAP) {
      const t = this.descent
      this.enterFloor(this.depth + 1)
      this.descent = t
      this.holdBlocked = true
      const { x, y } = this.hero
      this.particles.burst({ ...spot(x, y), colors: DUST, count: 10, speed: 35 }, DESCENT_HOLD + DESCENT_FADE / 2)
      // Only start the message's clock once the black has lifted enough to read it.
      this.say(`FLOOR ${this.depth} - THE MONSTERS HERE ARE TOUGHER`, PALETTE.ember, DESCENT_HOLD + DESCENT_FADE)
    }
    if (this.descent >= DESCENT_END) this.descent = null
  }

  /** The first glimpse of the way down gets a word. */
  private watchStairs() {
    const { stairs } = this.dungeon
    if (this.stairsSpotted || !this.vision.sees(stairs.x, stairs.y)) return
    this.stairsSpotted = true
    this.say('YOU SPOT THE STAIRS DOWN', PALETTE.flame)
    this.sfx.play('spot')
  }

  private update(dt: number) {
    const { input } = this
    if (input.pressed('debug')) this.showDebug = !this.showDebug
    if (input.pressed('pause')) this.loop.paused = true
    if (input.pressed('mute')) {
      const muted = this.sfx.toggle()
      this.sfx.play('select')
      if (this.scene === 'play') this.say(muted ? 'SOUND OFF' : 'SOUND ON', PALETTE.dim)
    }

    this.time += dt
    this.prev = { ...this.heroPx }
    this.prevCam = { ...this.cam }
    // Torchlight: layered sines read as an organic flicker.
    this.flicker = 1 + 0.04 * Math.sin(this.time * 9) + 0.03 * Math.sin(this.time * 23.7)

    if (this.scene === 'title') {
      this.updateTitle(dt)
      input.endFrame()
      return
    }

    if (input.pressed('tiles')) this.showTileset = !this.showTileset
    if (input.pressed('map')) this.showMap = !this.showMap
    if (input.pressed('fog')) this.revealed = !this.revealed
    if (input.pressed('regen')) this.play(randomSeed())
    if (this.result && this.deathFx >= GAME_OVER_READY) {
      if (input.pressed('confirm')) this.play(randomSeed())
      else if (input.pressed('retry')) this.play(this.runSeed)
    }

    if (!this.showTileset && !this.showMap && !this.hero.dead && this.descent === null) this.readIntent(dt)

    // Hand the plan to the hero only once the previous tween has landed, so
    // the sprite never lags behind the simulation by more than one step.
    if (!this.anim && this.buffered) {
      this.hero.plan(this.buffered)
      this.buffered = null
    }
    this.turns.process()
    let delay = 0 // how long the hero's own move takes to play out
    for (const e of this.hero.takeEvents()) {
      if (e.kind === 'step') {
        this.anim = { kind: 'step', fromX: e.fromX, fromY: e.fromY, t: 0 }
        delay = STEP_TIME
        this.sfx.play('step')
        // Swiftness leaves a cold shimmer where the hero just was.
        if (this.hero.swift > 0) {
          this.particles.burst({ ...spot(e.fromX, e.fromY), colors: SWIFT_TRAIL, count: 3, speed: 10, gravity: false, glow: true, life: 0.4 })
        }
      } else if (e.kind === 'pickup') {
        this.onPickup(e.item, e.taken, delay)
      } else if (e.kind === 'quaff') {
        this.anim = { kind: 'rest', t: 0 }
        delay = STEP_TIME
        this.onQuaff(e.item, e.healed)
        this.sfx.play('quaff')
      } else if (e.kind === 'attack') {
        this.anim = { kind: 'bump', dx: e.dx, dy: e.dy, t: 0 }
        this.holdBlocked = true // every swing is a deliberate key press
        delay = BUMP_TIME
        this.monsters.find((v) => v.monster === e.target)?.wound(IMPACT_TIME)
        this.floaters.hit(e.hit, e.target.x, e.target.y, e.hit.crit ? PALETTE.flame : PALETTE.bone, IMPACT_TIME)
        this.impact(e.target, e.hit, GORE[e.target.name], e.dx, e.dy, IMPACT_TIME)
        this.sfx.play(e.hit.crit ? 'crit' : e.hit.damage ? 'hit' : 'miss', IMPACT_TIME)
        if (e.target.dead) {
          this.sfx.play('kill', IMPACT_TIME)
          this.turns.remove(e.target)
          this.splatter(e.target, GORE[e.target.name], 20, 80, IMPACT_TIME)
          this.shake.add(SHAKE_KILL, IMPACT_TIME)
        }
      } else if (e.kind === 'bump') {
        this.anim = { kind: 'bump', dx: e.dx, dy: e.dy, t: 0 }
        this.holdBlocked = true // don't keep head-butting the wall while held
        // A puff of grit where the hero's shoulder meets the stone.
        const { x, y } = this.hero
        this.particles.burst(
          { ...spot(x, y), x: x * TILE + TILE / 2 + e.dx * 6, colors: DUST, count: 4, speed: 30, dx: -e.dx, dy: -e.dy },
          IMPACT_TIME,
        )
        this.shake.add(SHAKE_BUMP, IMPACT_TIME)
        this.sfx.play('bump', IMPACT_TIME)
      } else if (e.kind === 'wait') {
        this.anim = { kind: 'rest', t: 0 } // paces held waits like walking
        this.waitFx = WAIT_FX_TIME
      } else if (e.kind === 'stairs') {
        this.descent = 0
        this.buffered = null
        this.sfx.play('stairs', STEP_TIME)
        this.holdBlocked = true
      }
    }
    this.updateMonsters(dt, delay)
    this.updateDescent(dt)
    this.watchStairs()
    this.health.update(dt)
    this.updateDeath(dt)
    this.floaters.update(dt)
    this.particles.update(dt)
    this.shake.update(dt)
    this.heroFlash = this.heroFlash.map((t) => t + dt).filter((t) => t < FLASH_TIME)
    this.waitFx = Math.max(0, this.waitFx - dt)
    if (this.toast && (this.toast.t += dt) >= TOAST_TIME) this.toast = null
    this.heroPx = this.animate(dt)
    this.fog.update(dt)

    const target = this.cameraTarget()
    const k = Math.min(1, dt * CAMERA_LAG)
    this.cam.x += (target.x - this.cam.x) * k
    this.cam.y += (target.y - this.cam.y) * k

    input.endFrame()
  }

  /**
   * Once the hero has visibly fallen: file the run (and maybe a new best), then
   * tick as each stat row of the game-over screen counts up.
   */
  private updateDeath(dt: number) {
    if (!this.fallen) return
    if (!this.result) {
      const { hero } = this
      this.result = { depth: this.depth, kills: hero.kills, gold: hero.gold, turns: this.turns.tick }
      this.newBest = submitRun(this.result)
      this.best = loadBest()
    }
    const before = this.deathFx
    this.deathFx += dt
    if (rowsShown(this.deathFx) > rowsShown(before)) this.sfx.play('select')
    if (this.newBest && before < GAME_OVER_READY && this.deathFx >= GAME_OVER_READY) this.sfx.play('pickup')
  }

  private updateMonsters(dt: number, delay: number) {
    const blows: (Blow & { by: MonsterKind })[] = []
    let alerted = false
    for (const view of this.monsters) {
      const seen = this.vision.sees(view.monster.x, view.monster.y)
      if (seen && !view.met) {
        view.met = true
        this.holdBlocked = true // new company: stop auto-walking and let the player react
      }
      const events = view.monster.takeEvents()
      alerted ||= seen && events.some((e) => e.kind === 'alert')
      const by = view.monster.name
      blows.push(...view.play(events, delay + blows.length * BLOW_GAP).map((b) => ({ ...b, by })))
      view.update(dt, seen || this.revealed)
    }
    if (alerted) this.sfx.play('alert')
    this.monsters = this.monsters.filter((v) => !v.gone)
    if (!blows.length) return
    this.holdBlocked = true // under attack: no sleepwalking through it
    for (const { hit, at } of blows) {
      this.floaters.hit(hit, this.hero.x, this.hero.y, PALETTE.wound, at)
      if (hit.damage) this.heroFlash.push(-at)
      this.impact(this.hero, hit, HERO_BLOOD, 0, 0, at, SHAKE_HURT)
      this.sfx.play(hit.damage ? 'hurt' : 'miss', at)
    }
    // Dropping at the first blow reads as a reaction; dying waits for the last one.
    const times = blows.map((b) => b.at)
    const last = Math.max(...times)
    this.health.hold(this.hero.dead ? last : Math.min(...times))
    if (this.hero.dead) {
      this.killer = blows.reduce((a, b) => (b.at > a.at ? b : a)).by
      this.splatter(this.hero, HERO_BLOOD, 28, 90, last)
      this.shake.add(SHAKE_DEATH, last)
      this.sfx.play('death', last)
    }
  }

  /**
   * Feedback for one blow landing `delay` seconds from now: a spray of `gore`
   * thrown along the blow's direction and a camera kick, plus sparks on a crit
   * or a puff of dust on a miss.
   */
  private impact(target: Vec, hit: Hit, gore: readonly string[], dx: number, dy: number, delay: number, kick = SHAKE_HIT) {
    const at = spot(target.x, target.y)
    if (!hit.damage) {
      this.particles.burst({ ...at, colors: DUST, count: 3, speed: 25, dx, dy }, delay)
      return
    }
    this.particles.burst({ ...at, colors: gore, count: hit.crit ? 14 : 7, speed: hit.crit ? 70 : 45, dx, dy }, delay)
    if (hit.crit) this.particles.burst({ ...at, colors: SPARKS, count: 8, speed: 60, glow: true, life: 0.35 }, delay)
    this.shake.add(hit.crit ? SHAKE_CRIT : kick, delay)
  }

  /** Whoever just died bursts apart in every direction. */
  private splatter(target: Vec, gore: readonly string[], count: number, speed: number, delay: number) {
    this.particles.burst({ ...spot(target.x, target.y), colors: gore, count, speed, life: 0.9 }, delay)
  }

  /** A line of text over the pack bar, replacing whatever was there; its clock starts after `delay` seconds. */
  private say(text: string, color: string = PALETTE.bone, delay = 0) {
    this.toast = { text, color, t: -delay }
  }

  /** Loot underfoot, felt once the step lands: a glint, a number, a message. */
  private onPickup(item: Item, taken: boolean, delay: number) {
    const look = ITEM_LOOKS[item.kind]
    const { name } = ITEMS[item.kind]
    if (!taken) {
      this.say(`PACK FULL - ${name} LEFT BEHIND`, PALETTE.dim)
      this.sfx.play('denied', delay)
      return
    }
    this.sfx.play(item.kind === 'gold' ? 'gold' : 'pickup', delay)
    this.particles.burst(
      { ...spot(item.x, item.y), colors: [look.tint, PALETTE.bone], count: 8, speed: 30, gravity: false, glow: true, life: 0.5 },
      delay,
    )
    if (item.kind === 'gold') {
      this.floaters.text(`+${item.amount}`, item.x, item.y, PALETTE.gold, delay)
      this.say(`${item.amount} GOLD`, PALETTE.gold)
    } else if (item.kind === 'whetstone') {
      const [min, max] = this.hero.damage
      this.say(`WHETSTONE - YOUR BLADE HITS ${min}-${max}`, look.tint)
    } else {
      this.say(`GOT A ${name}`, look.tint)
    }
  }

  /** Drinking from the pack: bubbles rise, and the effect is spelled out. */
  private onQuaff(kind: ItemKind, healed: number) {
    const look = ITEM_LOOKS[kind]
    const { x, y } = this.hero
    this.particles.burst({ ...spot(x, y), colors: [look.tint, PALETTE.bone], count: 12, speed: 25, gravity: false, glow: true, life: 0.7 })
    if (healed) this.floaters.text(`+${healed}`, x, y, PALETTE.life)
    if (kind === 'potion') this.say(healed ? 'YOUR WOUNDS CLOSE' : 'YOU FEEL NO DIFFERENT', look.tint)
    else if (kind === 'elixir') this.say(`VIGOR! MAX HP NOW ${this.hero.maxHp}`, look.tint)
    else this.say('THE WORLD SLOWS DOWN AROUND YOU', look.tint)
  }

  /**
   * Turn keys into at most one buffered intent. A fresh press always wins (and
   * can be queued mid-tween, so fast tapping feels responsive); holding a key
   * past `REPEAT_DELAY` keeps walking one tile per tween.
   */
  private readIntent(dt: number) {
    const { input } = this
    const slot = SLOT_ACTIONS.findIndex((a) => input.pressed(a))
    if (slot >= 0) {
      if (this.hero.pack.slots[slot]) this.buffered = { kind: 'use', slot }
      else {
        this.say(`SLOT ${slot + 1} IS EMPTY`, PALETTE.dim)
        this.sfx.play('denied')
      }
      this.holdBlocked = true
      return
    }
    const fresh = directionOf((a) => input.pressed(a)) ?? (input.pressed('wait') ? WAIT : null)
    if (fresh) {
      this.buffered = fresh
      this.holdTime = 0
      this.holdBlocked = false
      return
    }

    const held = directionOf((a) => input.down(a)) ?? (input.down('wait') ? WAIT : null)
    if (!held) {
      this.holdTime = 0
      this.holdBlocked = false
      return
    }
    this.holdTime += dt
    if (this.holdTime >= REPEAT_DELAY && !this.holdBlocked && !this.buffered && !this.anim && !this.hero.hasPlan) {
      this.buffered = held
    }
  }

  /** Advance the hero tween and return the sprite's pixel position. */
  private animate(dt: number): Vec {
    const tx = this.hero.x * TILE
    const ty = this.hero.y * TILE
    const a = this.anim
    if (!a) return { x: tx, y: ty }

    if (a.kind === 'step') {
      a.t = Math.min(1, a.t + dt / STEP_TIME)
      if (a.t >= 1) this.anim = null
      const k = easeOutQuad(a.t)
      return { x: lerp(a.fromX * TILE, tx, k), y: lerp(a.fromY * TILE, ty, k) }
    }

    if (a.kind === 'rest') {
      a.t += dt / STEP_TIME
      if (a.t >= 1) this.anim = null
      return { x: tx, y: ty }
    }

    // Bump: lunge toward the wall and spring back.
    a.t = Math.min(1, a.t + dt / BUMP_TIME)
    if (a.t >= 1) this.anim = null
    const push = lungeOffset(a.t)
    return { x: tx + a.dx * push, y: ty + a.dy * push }
  }

  /** Center on the hero, clamped so the view never leaves the map. */
  private cameraTarget(): Vec {
    const maxX = Math.max(0, this.map.w * TILE - VIEW_W)
    const maxY = Math.max(0, this.map.h * TILE - VIEW_H)
    return {
      x: clamp(this.heroPx.x + TILE / 2 - VIEW_W / 2, 0, maxX),
      y: clamp(this.heroPx.y + TILE / 2 - VIEW_H / 2, 0, maxY),
    }
  }

  private render(alpha: number) {
    const { ctx } = this.screen
    // Shake moves the world only: the HUD stays put.
    const shake = this.shake.offset
    const camX = Math.round(lerp(this.prevCam.x, this.cam.x, alpha)) + shake.x
    const camY = Math.round(lerp(this.prevCam.y, this.cam.y, alpha)) + shake.y
    // Tile-space top-left of the hero, in screen pixels.
    const x = Math.round(lerp(this.prev.x, this.heroPx.x, alpha)) - camX
    const y = Math.round(lerp(this.prev.y, this.heroPx.y, alpha)) - camY
    const hop = this.anim?.kind === 'step' && Math.sin(this.anim.t * Math.PI) > 0.5 ? 1 : 0

    ctx.fillStyle = PALETTE.void
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    const title = this.scene === 'title'
    const all = this.revealed || title // no fog: the cheat, or the title's lit-up overview
    this.tiles.draw(ctx, camX, camY, this.time, all ? null : this.vision)
    const loot = this.visibleItems(camX, camY)
    for (const { item, x: ix, y: iy } of loot) drawItem(ctx, item, ix, iy, this.time)
    if (!title && this.awaitingInput()) this.drawTurnCursor(ctx, x, y)
    // Back to front, so whoever stands lower on screen overlaps the rest.
    const creatures = [
      {
        y: this.heroPx.y,
        draw: () =>
          this.fallen
            ? drawSprite(ctx, GRAVE_SPRITE, GRAVE_COLORS, x + SPRITE_X, y + SPRITE_Y)
            : drawSprite(
                ctx,
                HERO_SPRITE,
                HERO_COLORS,
                x + SPRITE_X,
                y + SPRITE_Y,
                this.hero.facing < 0,
                hop,
                this.heroFlash.some((t) => t >= 0) ? PALETTE.bone : undefined,
              ),
      },
      ...this.monsters.map((m) => ({ y: m.groundY, draw: () => m.draw(ctx, camX, camY, alpha, this.time) })),
    ]
    for (const c of creatures.sort((a, b) => a.y - b.y)) c.draw()
    this.particles.draw(ctx, camX, camY, false)

    this.lighting.add(x + TILE / 2, y + TILE / 2, 96 * this.flicker, 1)
    for (const t of this.tiles.visibleTorches(camX, camY)) {
      // A torch only casts light while the hero can see it.
      const lit = all ? 1 : this.fog.litAt(t.tx, t.ty)
      if (lit === 0) continue
      const f = 1 + 0.06 * Math.sin(this.time * 11 + t.seed) + 0.04 * Math.sin(this.time * 27 + t.seed * 3)
      this.lighting.add(t.x, t.y, 60 * f, 0.9 * lit)
    }
    // The way down smoulders, so it can be picked out across a dark room.
    const { stairs } = this.dungeon
    if (all || this.vision.sees(stairs.x, stairs.y)) {
      const glow = 1 + 0.15 * Math.sin(this.time * 3)
      this.lighting.add(stairs.x * TILE - camX + TILE / 2, stairs.y * TILE - camY + TILE / 2, 26 * glow, 0.5)
    }
    // Potions in sight shine faintly through the gloom.
    for (const { item, x: ix, y: iy } of loot) {
      if (ITEM_LOOKS[item.kind].glow && (all || this.vision.sees(item.x, item.y))) {
        this.lighting.add(ix + TILE / 2, iy + TILE / 2 + 2, 18 * this.flicker, 0.35)
      }
    }
    this.lighting.apply(ctx)
    this.particles.draw(ctx, camX, camY, true)
    if (!all) this.fog.draw(ctx, camX, camY)

    for (const m of this.monsters) m.drawStatus(ctx, camX, camY, alpha, this.time)
    this.floaters.draw(ctx, camX, camY)
    if (this.waitFx > 0) this.drawWaitFx(ctx, x, y)
    if (title) {
      drawTitle(ctx, { time: this.titleTime, seed: seedLabel(this.runSeed), best: this.best, muted: this.sfx.muted, tileset: this.tileset })
      if (this.showDebug) this.drawDebug(ctx, x + camX, y + camY, camX, camY)
      if (this.loop.paused) this.drawPaused(ctx)
      return
    }
    this.drawLowHealth(ctx)
    this.drawHud(ctx)
    if (this.result) {
      drawGameOver(ctx, {
        t: this.deathFx,
        time: this.time,
        run: this.result,
        killer: this.killer,
        floorName: floorName(this.depth),
        best: this.best,
        newBest: this.newBest,
      })
    } else {
      this.drawPack(ctx)
      drawTextCentered(ctx, 'WASD MOVE  SPACE WAIT  1-6 USE  M MAP  N NEW  X SOUND  P PAUSE', VIEW_W / 2, VIEW_H - 9, PALETTE.dim)
    }

    if (this.showMap) this.drawMinimap(ctx)
    if (this.showTileset) this.drawTileset(ctx)
    if (this.showDebug) this.drawDebug(ctx, x + camX, y + camY, camX, camY)
    if (this.descent !== null) this.drawDescent(ctx, this.descent)
    if (this.loop.paused) this.drawPaused(ctx)
  }

  /** The hero is idle and the scheduler is waiting on the player. */
  private awaitingInput() {
    return !this.anim && !this.buffered && !this.hero.hasPlan && !this.hero.dead
  }

  /** Dead on screen too: the killing blow has landed. */
  private get fallen() {
    return this.health.hp <= 0
  }

  /**
   * Status plates in the top corners. Left: health (blinking when low), gold,
   * blade damage and any swiftness left. Right: floor, turn and kill count, plus
   * a muted speaker when the sound is off.
   */
  private drawHud(ctx: CanvasRenderingContext2D) {
    const { hero } = this
    const { hp } = this.health
    const low = hp <= hero.maxHp * LOW_HP && Math.sin(this.time * 8) > 0
    drawPanel(ctx, 2, 2, 80, hero.swift > 0 ? 27 : 19)
    drawHudIcon(ctx, 'heart', 5, 5)
    this.health.draw(ctx, 13, 5, 40, 5, low ? PALETTE.flame : PALETTE.blood)
    drawText(ctx, `${hp}/${hero.maxHp}`, 57, 5, low ? PALETTE.flame : PALETTE.bone)
    drawHudIcon(ctx, 'coin', 5, 13)
    drawText(ctx, `${hero.gold}`, 12, 13, PALETTE.gold)
    drawHudIcon(ctx, 'sword', 44, 13)
    drawText(ctx, `${hero.damage[0]}-${hero.damage[1]}`, 51, 13, PALETTE.bone)
    if (hero.swift > 0) {
      const fading = hero.swift <= 4 && Math.sin(this.time * 10) < 0
      drawHudIcon(ctx, 'wing', 5, 21)
      drawText(ctx, `SWIFT ${hero.swift}`, 12, 21, fading ? PALETTE.sky : PALETTE.skyLight)
    }

    const right = VIEW_W - 5
    drawPanel(ctx, VIEW_W - 50, 2, 48, 27)
    const depth = `FLOOR ${this.depth}`
    drawText(ctx, depth, right - textWidth(depth), 5, PALETTE.flame)
    const turn = `TURN ${this.turns.tick}`
    drawText(ctx, turn, right - textWidth(turn), 13, PALETTE.boneShade)
    const kills = `${hero.kills}`
    drawText(ctx, kills, right - textWidth(kills), 21, PALETTE.bone)
    drawHudIcon(ctx, 'skull', right - textWidth(kills) - 7, 21)
    if (this.sfx.muted) drawHudIcon(ctx, 'mute', VIEW_W - 47, 21)
  }

  /** Close to death, the edges of the screen pulse red. */
  private drawLowHealth(ctx: CanvasRenderingContext2D) {
    const { hp } = this.health
    const { maxHp } = this.hero
    if (hp <= 0 || hp > maxHp * LOW_HP) return
    const danger = 1 - hp / (maxHp * LOW_HP) // 0 at the threshold, 1 on the brink
    drawVignette(ctx, (0.5 + 0.5 * danger) * (0.65 + 0.35 * Math.sin(this.time * 5)))
  }

  /** Items on explored ground inside the view, with their tile's screen position. */
  private visibleItems(camX: number, camY: number) {
    return this.floor.items
      .filter((item) => this.revealed || this.scene === 'title' || this.vision.knows(item.x, item.y))
      .map((item) => ({ item, x: item.x * TILE - camX, y: item.y * TILE - camY }))
      .filter(({ x, y }) => x > -TILE && y > -TILE && x < VIEW_W && y < VIEW_H)
  }

  /** The pack as a row of numbered slots along the bottom, with the latest message floating over it. */
  private drawPack(ctx: CanvasRenderingContext2D) {
    const { hero } = this
    const cell = 12
    const gap = 2
    const w = PACK_SLOTS * cell + (PACK_SLOTS - 1) * gap
    const ox = Math.round((VIEW_W - w) / 2)
    const oy = VIEW_H - 31
    for (let i = 0; i < PACK_SLOTS; i++) {
      const x = ox + i * (cell + gap)
      const slot = hero.pack.slots[i]
      ctx.fillStyle = PALETTE.stoneEdge
      ctx.fillRect(x - 1, oy - 1, cell + 2, cell + 2)
      ctx.fillStyle = 'rgba(13, 11, 20, 0.85)'
      ctx.fillRect(x, oy, cell, cell)
      drawText(ctx, `${i + 1}`, x + 4, oy + cell + 2, slot ? PALETTE.ember : PALETTE.stoneEdge)
      if (!slot) continue
      drawIcon(ctx, slot.kind, x + 2, oy + 2)
      if (slot.count > 1) {
        const n = `${slot.count}`
        drawText(ctx, n, x + cell - 3, oy + cell - 4, PALETTE.void)
        drawText(ctx, n, x + cell - 4, oy + cell - 5, PALETTE.bone)
      }
    }

    if (this.toast) {
      const { text, color, t } = this.toast
      ctx.globalAlpha = Math.min(1, (TOAST_TIME - t) * 2)
      drawTextCentered(ctx, text.toUpperCase(), VIEW_W / 2, oy - 10, color)
      ctx.globalAlpha = 1
    }
  }

  /**
   * Down the stairs: black closes in, the new floor's number and name hold for
   * a beat, then the black lifts on the floor below.
   */
  private drawDescent(ctx: CanvasRenderingContext2D, t: number) {
    const veil =
      t < STEP_TIME ? 0 : t < DESCENT_SWAP ? (t - STEP_TIME) / DESCENT_FADE : t < DESCENT_SWAP + DESCENT_HOLD ? 1 : (DESCENT_END - t) / DESCENT_FADE
    if (veil <= 0) return
    ctx.globalAlpha = clamp(veil, 0, 1)
    ctx.fillStyle = PALETTE.void
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    if (t >= DESCENT_SWAP) {
      // The title rises a couple of pixels as it settles in.
      const rise = Math.round(2 * (1 - clamp((t - DESCENT_SWAP) / 0.3, 0, 1)))
      drawTextCentered(ctx, `FLOOR ${this.depth}`, VIEW_W / 2, 68 + rise, PALETTE.flame, 3)
      drawTextCentered(ctx, floorName(this.depth), VIEW_W / 2, 94 + rise, PALETTE.ember)
    }
    ctx.globalAlpha = 1
  }

  /** Four pulsing corner ticks around the hero's tile: "your move". */
  private drawTurnCursor(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const inset = Math.sin(this.time * 5) > 0 ? 0 : 1
    const a = inset
    const b = TILE - 1 - inset
    ctx.fillStyle = PALETTE.ember
    ctx.globalAlpha = 0.55
    for (const [cx, cy, sx, sy] of [
      [a, a, 1, 1],
      [b, a, -1, 1],
      [a, b, 1, -1],
      [b, b, -1, -1],
    ]) {
      ctx.fillRect(x + cx, y + cy, 1, 1)
      ctx.fillRect(x + cx + sx, y + cy, 1, 1)
      ctx.fillRect(x + cx, y + cy + sy, 1, 1)
    }
    ctx.globalAlpha = 1
  }

  /** Waiting a turn: a little "Z" drifts up and fades out. */
  private drawWaitFx(ctx: CanvasRenderingContext2D, x: number, y: number) {
    const t = 1 - this.waitFx / WAIT_FX_TIME
    ctx.globalAlpha = 1 - t
    drawText(ctx, 'Z', x + 11 + Math.round(Math.sin(t * 6)), y + 2 - Math.round(t * 8), PALETTE.bone)
    ctx.globalAlpha = 1
  }

  /**
   * Floor overview at 2px per tile: explored ground only, with what's in sight
   * picked out brighter. Revealed, it shows the whole floor and outlines the BSP
   * leaves that shaped it.
   */
  private drawMinimap(ctx: CanvasRenderingContext2D) {
    const { map, leaves, rooms } = this.dungeon
    const { vision, revealed } = this
    const s = 2
    const w = map.w * s
    const h = map.h * s
    const ox = Math.round((VIEW_W - w) / 2)
    const oy = Math.round((VIEW_H - h) / 2) + 3

    ctx.fillStyle = 'rgba(13, 11, 20, 0.92)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    const summary = revealed ? `${rooms.length} ROOMS` : `${Math.floor(vision.progress * 100)}% EXPLORED`
    drawTextCentered(ctx, `FLOOR ${this.depth}  -  SEED ${seedLabel(this.runSeed)}  -  ${summary}`, VIEW_W / 2, oy - 10, PALETTE.ember)

    ctx.fillStyle = PALETTE.stoneDark
    for (const leaf of revealed ? leaves : []) {
      ctx.fillRect(ox + leaf.x * s, oy + leaf.y * s, leaf.w * s, 1)
      ctx.fillRect(ox + leaf.x * s, oy + leaf.y * s, 1, leaf.h * s)
    }
    ctx.fillRect(ox, oy, w, 1)
    ctx.fillRect(ox, oy, 1, h)
    ctx.fillRect(ox + w, oy, 1, h)
    ctx.fillRect(ox, oy + h, w + 1, 1)

    const colors: Partial<Record<number, string>> = {
      [T.Floor]: PALETTE.iron,
      [T.Wall]: PALETTE.stoneEdge,
      [T.Door]: PALETTE.woodLight,
      [T.Stairs]: PALETTE.flame,
    }
    for (let ty = 0; ty < map.h; ty++) {
      for (let tx = 0; tx < map.w; tx++) {
        const color = colors[map.get(tx, ty)]
        if (!color || !(revealed || vision.knows(tx, ty))) continue
        ctx.globalAlpha = revealed || vision.sees(tx, ty) ? 1 : 0.55
        ctx.fillStyle = color
        ctx.fillRect(ox + tx * s, oy + ty * s, s, s)
      }
    }

    ctx.globalAlpha = 1

    // Loot already spotted glints gold.
    ctx.fillStyle = PALETTE.gold
    for (const item of this.floor.items) {
      if (revealed || vision.knows(item.x, item.y)) ctx.fillRect(ox + item.x * s, oy + item.y * s, s, s)
    }

    // Monsters in sight: pale while calm, glowing once they are after you.
    for (const m of this.floor.monsters) {
      if (!revealed && !vision.sees(m.x, m.y)) continue
      ctx.fillStyle = m.mood === 'hunt' ? PALETTE.ember : PALETTE.bone
      ctx.fillRect(ox + m.x * s, oy + m.y * s, s, s)
    }

    // Stairs pulse (once found), hero blinks.
    const { stairs } = this.dungeon
    if ((revealed || vision.knows(stairs.x, stairs.y)) && Math.sin(this.time * 6) > 0) {
      ctx.fillStyle = PALETTE.flame
      ctx.fillRect(ox + stairs.x * s - 1, oy + stairs.y * s - 1, s + 2, s + 2)
    }
    if (Math.sin(this.time * 10) > -0.3) {
      ctx.fillStyle = PALETTE.blood
      ctx.fillRect(ox + this.hero.x * s - 1, oy + this.hero.y * s - 1, s + 2, s + 2)
    }
    drawTextCentered(ctx, 'M TO CLOSE  -  V TOGGLE FOG  -  N NEW DUNGEON', VIEW_W / 2, oy + h + 5, PALETTE.dim)
  }

  /** Atlas viewer: every baked tile laid out on a checkerboard. */
  private drawTileset(ctx: CanvasRenderingContext2D) {
    const { names } = this.tileset
    const cols = 12
    const cell = TILE + 4
    const w = cols * cell
    const h = Math.ceil(names.length / cols) * cell
    const ox = Math.round((VIEW_W - w) / 2)
    const oy = Math.round((VIEW_H - h) / 2) + 4

    ctx.fillStyle = 'rgba(13, 11, 20, 0.9)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    drawTextCentered(ctx, `TILESET - ${names.length} TILES`, VIEW_W / 2, oy - 14, PALETTE.ember)
    names.forEach((name, i) => {
      const x = ox + (i % cols) * cell + 2
      const y = oy + Math.floor(i / cols) * cell + 2
      for (let cy = 0; cy < TILE; cy += 4) {
        for (let cx = 0; cx < TILE; cx += 4) {
          ctx.fillStyle = (cx + cy) % 8 ? PALETTE.stoneDark : PALETTE.stone
          ctx.fillRect(x + cx, y + cy, 4, 4)
        }
      }
      this.tileset.draw(ctx, name, x, y)
    })
    drawTextCentered(ctx, 'T TO CLOSE', VIEW_W / 2, oy + h + 4, PALETTE.dim)
  }

  private drawDebug(ctx: CanvasRenderingContext2D, x: number, y: number, camX: number, camY: number) {
    const { fps, ups } = this.loop.stats
    const { hero } = this
    const { monsters } = this.floor
    const lines = [
      `FPS ${fps}`,
      `UPS ${ups}`,
      `POS ${x},${y}`,
      `TILE ${hero.x},${hero.y}`,
      `CAM ${camX},${camY}`,
      `TURN ${this.turns.tick}`,
      `ENERGY ${hero.energy}`,
      `STEPS ${hero.steps}  BUMPS ${hero.bumps}`,
      `KILLS ${hero.kills}  GOLD ${hero.gold}`,
      `DMG ${hero.damage[0]}-${hero.damage[1]}  SPEED ${hero.speed}`,
      `ITEMS ${this.floor.items.length}  PACK ${hero.pack.slots.length}/${PACK_SLOTS}`,
      `FLOOR ${this.depth}  SEED ${seedLabel(this.runSeed)}`,
      `FLOOR SEED ${seedLabel(this.dungeon.seed)}`,
      `SEEN ${Math.floor(this.vision.progress * 100)}%${this.revealed ? ' (NO FOG)' : ''}`,
      `FOES ${monsters.length}  HUNTING ${monsters.filter((m) => m.mood === 'hunt').length}`,
      `SCALE ${this.screen.scale}X`,
    ]
    ctx.fillStyle = 'rgba(13, 11, 20, 0.8)'
    ctx.fillRect(2, 12, 74, lines.length * 7 + 3)
    lines.forEach((line, i) => drawText(ctx, line, 4, 14 + i * 7, PALETTE.bone))
  }

  private drawPaused(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = 'rgba(13, 11, 20, 0.7)'
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    drawTextCentered(ctx, 'PAUSED', VIEW_W / 2, VIEW_H / 2 - 12, PALETTE.ember, 3)
    drawTextCentered(ctx, 'CLICK OR PRESS ANY KEY', VIEW_W / 2, VIEW_H / 2 + 10, PALETTE.dim)
    this.armResume()
  }

  private resumeArmed = false
  private armResume() {
    if (this.resumeArmed) return
    this.resumeArmed = true
    const resume = () => {
      this.loop.paused = false
      this.resumeArmed = false
      window.removeEventListener('keydown', resume)
      window.removeEventListener('pointerdown', resume)
    }
    // Defer so the key that paused the game doesn't immediately resume it.
    setTimeout(() => {
      window.addEventListener('keydown', resume)
      window.addEventListener('pointerdown', resume)
    }, 150)
  }
}

const WAIT: Intent = { kind: 'wait' }

/** Burst origin for a creature on tile `tx`,`ty`: the middle of its sprite, falling back to its feet. */
function spot(tx: number, ty: number) {
  return {
    x: tx * TILE + TILE / 2,
    y: ty * TILE + SPRITE_Y + 4,
    ground: ty * TILE + SPRITE_Y + 8,
  }
}

/** First direction among the four that `test` reports, as a move intent. */
function directionOf(test: (a: 'up' | 'down' | 'left' | 'right') => boolean): Intent | null {
  if (test('up')) return { kind: 'move', dx: 0, dy: -1 }
  if (test('down')) return { kind: 'move', dx: 0, dy: 1 }
  if (test('left')) return { kind: 'move', dx: -1, dy: 0 }
  if (test('right')) return { kind: 'move', dx: 1, dy: 0 }
  return null
}

/** Seeds are shown (and shared in the URL) as 8 uppercase hex digits. */
function seedLabel(seed: number) {
  return seed.toString(16).toUpperCase().padStart(8, '0')
}

/** `#1A2B3C4D` in the URL replays that exact dungeon. */
function seedFromUrl() {
  const m = /^#([0-9a-f]{1,8})$/i.exec(location.hash)
  return m ? parseInt(m[1], 16) >>> 0 : null
}
