import { z } from 'zod'

export const repositoryNameSchema = z
  .string()
  .min(1)
  .max(255)
  .refine(
    (name) =>
      !/[<>:"/\\|?*]/.test(name) &&
      ![...name].some((character) => character.charCodeAt(0) < 32) &&
      !/[. ]$/.test(name) &&
      !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name),
    'Enter a valid folder name for Windows and Unix systems.'
  )

export function defaultRepositoryName(projectName: string): string {
  return projectName
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
}
