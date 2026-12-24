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

export const fontOptionLimit = 50

/** Limit before Mantine builds option metadata, sharing the budget across both groups. */
export function fontOptions(fonts: string[], search: string): { group: string; items: string[] }[] {
  const query = search.trim().toLowerCase()
  let remaining = fontOptionLimit
  function matching(names: string[]): string[] {
    const matches: string[] = []
    for (const name of names) {
      if (!remaining) break
      if (name.toLowerCase().includes(query)) {
        matches.push(name)
        remaining--
      }
    }
    return matches
  }
  return [
    { group: 'Built-in fonts', items: matching(builtInFonts) },
    { group: 'System fonts', items: matching(fonts) }
  ].filter((group) => group.items.length)
}
