import { z } from 'zod'

// Shared schema instances: hooks compare schemas by identity between renders.
export const savedFlag = z.boolean()
export const savedNumber = z.number()
export const savedText = z.string()
export const savedIds = z.array(z.string())
