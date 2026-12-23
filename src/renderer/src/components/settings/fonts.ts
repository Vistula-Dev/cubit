export const builtInFonts = ['JetBrains Mono', 'Inter', 'Joan', 'Atkinson Hyperlegible']

interface LocalFontData {
  family: string
}

export interface LocalFontWindow {
  queryLocalFonts?: () => Promise<LocalFontData[]>
}

export async function discoverSystemFonts(source: LocalFontWindow): Promise<string[]> {
  try {
    const fonts = await source.queryLocalFonts?.()
    return [...new Set(fonts?.map((font) => font.family))]
      .filter((family) => !builtInFonts.includes(family))
      .sort((first, second) => first.localeCompare(second))
  } catch {
    return []
  }
}
