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

/**
 * Same look as the warrior, mage and archer exports (64x64, side view, black outline).
 * No direction here: the v3 mode draws a south-facing sprite first, then rotates it to east.
 */
export const SHARED_STYLE =
  'chibi, 3 heads tall, full body, centered, feet on the bottom of the canvas, ' +
  'single color black outline, basic shading, medium detail, transparent background, no text'

/**
 * Estimated generations per call at 64px. create-character-v3 from text = 1 + ceil(64*64*8 / 65536) = 2
 * (PixelLab API docs, Dec 2026); 8-frame clip = 2 (MCP docs and real charge, 1 Jan 2027; it was 1 before).
 * The script logs the real balance change after every call, so correct these after the first run.
 */
export const COST = { createCharacter: 2, animate: 2 } as const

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
      {
        name: 'cast_heal',
        // "raise the staff" makes it swing behind the head, so the staff stays upright here
        action:
          'leans back slightly, then thrusts the upright staff a little forward; the charm at the top flares with a bright ' +
          'golden glow, then the glow fades; the staff stays vertical in front and never crosses the face or head',
        frames: 8,
      },
      { name: 'death', action: 'drop to the knees, staff falls, collapse onto the ground', frames: 8 },
    ],
  },
  // Add mobs here only if free generations are left. Example:
  // { id: 'slime', description: 'green slime blob with a happy face', size: 64, clips: [...] },
]
