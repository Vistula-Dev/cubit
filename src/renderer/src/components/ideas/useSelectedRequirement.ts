import { useSyncExternalStore } from 'react'
import type { SpecificationNavigation, SpecificationPart } from './SpecificationNavigation'

export function useSelectedRequirement(navigation: SpecificationNavigation): string | null {
  return useSyncExternalStore(navigation.subscribe, navigation.getSelected)
}

export function useIsSelected(
  navigation: SpecificationNavigation,
  part: SpecificationPart
): boolean {
  return useSyncExternalStore(navigation.subscribe, () => navigation.getSelected() === part)
}

export function useIsReading(
  navigation: SpecificationNavigation,
  part: SpecificationPart
): boolean {
  return useSyncExternalStore(navigation.subscribe, () => navigation.getReading() === part)
}
