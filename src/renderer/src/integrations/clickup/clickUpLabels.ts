export function clickUpLabel(value: string): string {
  return value.toLowerCase().replace(/(^|[\s_-])\p{L}/gu, (letter) => letter.toUpperCase())
}
