import { ideaProjectDefaultsSchema, type IdeaProjectDefaults } from '../../shared/ideas.ts'
import { generateIdeaContent, type IdeaGenerationInput } from './generateIdeaContent.ts'

export function generateProjectDefaults(input: IdeaGenerationInput): Promise<IdeaProjectDefaults> {
  return generateIdeaContent(
    input,
    ideaProjectDefaultsSchema,
    'Suggest Project creation defaults',
    'Use the latest human decisions across the discussion and adopted findings. If the human chose a Project name, use it; otherwise choose a short, descriptive noun phrase, never an imperative. The name need not match the Idea title. Write a terse, human-readable description, ideally one paragraph, covering the core product type, main programming language, key frameworks, and relevant platform characteristics. Skip secondary frameworks when unnecessary. Do not copy the Idea objective verbatim. Do not invent technical decisions that have not been made.'
  )
}
