/** Keyboard state: `down` = held right now, `pressed` = went down this update. */
export type Action = 'up' | 'down' | 'left' | 'right' | 'debug' | 'pause' | 'tiles' | 'map' | 'regen'

const BINDINGS: Record<string, Action> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  F3: 'debug',
  Backquote: 'debug',
  KeyP: 'pause',
  Escape: 'pause',
  KeyT: 'tiles',
  KeyM: 'map',
  KeyN: 'regen',
}

export class Input {
  private held = new Set<Action>()
  private fresh = new Set<Action>()

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      const action = BINDINGS[e.code]
      if (!action) return
      e.preventDefault()
      if (!e.repeat) this.fresh.add(action)
      this.held.add(action)
    })
    target.addEventListener('keyup', (e) => {
      const action = BINDINGS[e.code]
      if (action) this.held.delete(action)
    })
    target.addEventListener('blur', () => this.held.clear())
  }

  down(action: Action) {
    return this.held.has(action)
  }

  pressed(action: Action) {
    return this.fresh.has(action)
  }

  /** Call once at the end of every fixed update. */
  endFrame() {
    this.fresh.clear()
  }
}
