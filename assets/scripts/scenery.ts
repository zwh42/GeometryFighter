// Permanent flight atlas IDs. The filename is package-relative on every host.
export const CARNIVAL = 8, BELFRY = 9, HIGHLAND = 10, BASALT = 11, HARVEST = 12
export const WASH = 13, GROVE = 14, DUNES = 15, SILHOUETTE = 16, PRESS = 17

// Practical light coordinates are measured on the 424-row source sheet,
// before aspect crop and camera travel. The glow follows the same texels.
function beacon(x: number, y: number, radius: number, rgb: number, energy: number) {
  return { x, y, radius, red: (rgb >> 16 & 255) / 255, green: (rgb >> 8 & 255) / 255, blue: (rgb & 255) / 255, energy }
}

function painting(id: number, name: string, file: string, leading: string, trailing: string,
  sky: string, exposure: number, source: ReturnType<typeof beacon>) {
  return { id, name, src: 'skies/' + file + '.png', leading, trailing, sky, exposure, source }
}

export const PAINTINGS = [
  painting(CARNIVAL, '云端马戏', 'carnival', '#ffe0a2', '#ff4942', '#274455', 0.86, beacon(145, 37, 42, 0xffd998, 0.31)),
  painting(BELFRY, '幽蓝钟楼', 'belfry', '#deeaff', '#ff9e4e', '#263c77', 0.80, beacon(97, 75, 72, 0x60adff, 0.35)),
  painting(HIGHLAND, '晴空草海', 'highland', '#7eddff', '#ffd658', '#285554', 0.76, beacon(53, 62, 51, 0xffdf76, 0.26)),
  painting(BASALT, '方块浮岛', 'basalt', '#b5ff52', '#48ede6', '#254476', 0.80, beacon(184, 379, 39, 0xff631f, 0.45)),
  painting(HARVEST, '麦田水车', 'harvest', '#ffcd4a', '#86ee6b', '#183659', 0.80, beacon(66, 90, 38, 0xffbe4b, 0.3)),
  painting(WASH, '水墨云山', 'wash', '#fff4da', '#ff5230', '#355570', 0.72, beacon(164, 52, 65, 0xff703e, 0.21)),
  painting(GROVE, '流萤秘林', 'grove', '#91ffdf', '#4fafff', '#064651', 1.02, beacon(109, 113, 66, 0x27ffda, 0.33)),
  painting(DUNES, '流金沙海', 'dunes', '#ffda76', '#ff4534', '#8a452b', 0.79, beacon(86, 74, 82, 0xffcf60, 0.31)),
  painting(SILHOUETTE, '雾中剪影', 'silhouette', '#ffffff', '#adb2b9', '#3a3b3d', 0.79, beacon(160, 116, 43, 0xffd094, 0.28)),
  painting(PRESS, '赤色分镜', 'press', '#ff2250', '#fff6e8', '#501127', 0.85, beacon(33, 53, 68, 0xff1c32, 0.29))
]

export type Painting = typeof PAINTINGS[number]

export function paintingFor(era: number): Painting | undefined {
  return PAINTINGS[era - CARNIVAL]
}

export interface SceneryFrame {
  painting: Painting
  time: number
  fade: number
  eyeX: number
  eyeY: number
}
