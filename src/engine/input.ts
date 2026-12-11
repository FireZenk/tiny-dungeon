/** Keyboard state: `down` = held right now, `pressed` = went down this update. */
export type Action = 'up' | 'down' | 'left' | 'right' | 'wait' | 'debug' | 'pause' | 'tiles' | 'map' | 'fog' | 'regen'

const BINDINGS: Record<string, Action> = {
  ArrowUp: 'up',
  KeyW: 'up',
  Numpad8: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  Numpad2: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  Numpad4: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Numpad6: 'right',
  Space: 'wait',
  Period: 'wait',
  Numpad5: 'wait',
  F3: 'debug',
  Backquote: 'debug',
  KeyP: 'pause',
  Escape: 'pause',
  KeyT: 'tiles',
  KeyM: 'map',
  KeyV: 'fog',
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

  /** True while any of the given actions is held. */
  anyDown(...actions: Action[]) {
    return actions.some((a) => this.held.has(a))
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
