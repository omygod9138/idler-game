// Art manifest for the PixelLab generator (tools/pixellab/generate.ts).
// One entry per art id = one folder in src/assets/sprites/<id>/.
// Clip names must match the role patterns in src/render/art.ts (ROLES):
//   idle: idle|breath|stand   walk: walk|run|march   attack: attack|slash|strike|stab|shoot|cast|fireball
//   death: death|dying|die|fall

export interface ClipSpec {
  /** folder and metadata key, e.g. 'cast_heal' */
  name: string
  /** text that describes the motion */
  action: string
  /** 4, 8 or 16 (animate-with-text-v3 guidance) */
  frames: 4 | 8 | 16
}

export interface ArtSpec {
  id: string
  /** character description; SHARED_STYLE is appended */
  description: string
  size: 64
  clips: ClipSpec[]
}

/** Same look as the warrior, mage and archer exports (64x64, side view, black outline). */
export const SHARED_STYLE =
  'chibi, 3 heads tall, side view facing right (east), full body, centered, feet on the bottom of the canvas, ' +
  'single color black outline, basic shading, medium detail, transparent background, no text'

/**
 * Estimated generations per call. Checked against the PixelLab MCP docs (Dec 2026):
 * standard character = 1 generation; v3 text animation at 64px, 8 frames = 1 generation.
 * The script logs the real balance change after every call, so correct these after the first run.
 */
export const COST = { createCharacter: 1, animate: 1 } as const

export const ART: ArtSpec[] = [
  {
    id: 'priest',
    description:
      'norse priestess healer, white hooded robe with gold trim, pale blue sash, ' +
      'wooden staff topped with a small glowing sun charm held in the right hand, calm kind eyes',
    size: 64,
    clips: [
      { name: 'idle', action: 'idle breathing, robe sways slightly, staff glow pulses', frames: 8 },
      { name: 'walk', action: 'walk forward at a calm pace, staff swings with each step', frames: 8 },
      { name: 'cast_heal', action: 'raise the staff, a soft golden light flares from the charm, then lower it', frames: 8 },
      { name: 'death', action: 'drop to the knees, staff falls, collapse onto the ground', frames: 8 },
    ],
  },
  // Add mobs here only if free generations are left. Example:
  // { id: 'slime', description: 'green slime blob with a happy face', size: 64, clips: [...] },
]
