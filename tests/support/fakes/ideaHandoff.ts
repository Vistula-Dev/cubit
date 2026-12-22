import { join } from 'node:path'
import { serveFakeCodex } from '../fakeCodex.ts'

/** Echoes the prompt and native skills, so tests can check what each Turn received. */
serveFakeCodex({
  skills: (cwd) => [
    {
      name: 'plan-method',
      description: 'Planning',
      scope: 'repo',
      path: join(cwd, 'plan-method', 'SKILL.md'),
      enabled: true
    }
  ],
  runTurn(turn) {
    const skills = turn.params.input.filter((item) => item.type === 'skill')
    turn.answer(`${turn.prompt}\nNative skills: ${JSON.stringify(skills)}`, {
      phase: 'final_answer'
    })
    turn.finish()
  }
})
