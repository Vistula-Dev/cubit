import { createContext } from 'react'

/** What is wrong at each field of the draft, by `data-specification-field`. */
export const FieldProblemsContext = createContext<ReadonlyMap<string, string>>(new Map())
