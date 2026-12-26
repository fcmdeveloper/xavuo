export const avatars = ['orbit', 'peaks', 'bloom', 'tide', 'moon', 'kite'] as const

export const shades = ['mint', 'ocean', 'iris', 'rose', 'honey'] as const
export const light = ['#18775A', '#135DA4', '#6248AB', '#A33860', '#925113']
export const dark = ['#A3F4CE', '#91D7FF', '#C9B8FF', '#FFB3C9', '#FFD18D']
// Keep the original six symbols (0–5) byte-identical. Tens select the tint.
export const validIcon = (index: number) =>
  Number.isInteger(index) &&
  index >= 0 &&
  index % 10 < avatars.length &&
  Math.floor(index / 10) < shades.length

export function appearance(p?: { walletColor?: number; chatStyle?: { color?: number } }) {
  const safe = (n = 0) => (Number.isInteger(n) && n >= 0 && n < shades.length ? n : 0)
  const wallet = safe(p?.walletColor)
  return { wallet, chat: safe(p?.chatStyle?.color ?? wallet), inherit: p?.chatStyle?.color === undefined }
}
