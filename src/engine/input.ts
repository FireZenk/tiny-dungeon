/** Keyboard state: `down` = held right now, `pressed` = went down this update. */
export type Action =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'wait'
  | 'debug'
  | 'pause'
  | 'tiles'
  | 'map'
  | 'fog'
  | 'regen'
  | 'confirm'
  | 'retry'
  | 'mute'
  | SlotAction

/** Number row 1-6: use whatever sits in that pack slot. */
export type SlotAction = 'slot1' | 'slot2' | 'slot3' | 'slot4' | 'slot5' | 'slot6'
export const SLOT_ACTIONS: readonly SlotAction[] = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6']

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
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyR: 'retry',
  KeyX: 'mute',
  Digit1: 'slot1',
  Digit2: 'slot2',
  Digit3: 'slot3',
  Digit4: 'slot4',
  Digit5: 'slot5',
  Digit6: 'slot6',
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
