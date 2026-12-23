import { useEffect, useState } from 'react'
import { discoverSystemFonts, type LocalFontWindow } from './fonts'

let systemFonts: Promise<string[]> | undefined

export function useSystemFonts(): string[] {
  const [fonts, setFonts] = useState<string[]>([])
  useEffect(() => {
    let active = true
    if (!systemFonts) systemFonts = discoverSystemFonts(window as LocalFontWindow)
    void systemFonts.then((fonts) => {
      if (active) setFonts(fonts)
    })
    return () => {
      active = false
    }
  }, [])
  return fonts
}
