import { serveFakeCodex } from '../fakeCodex.ts'

let config: unknown

/** Answers every Turn with the sandbox policy and Thread configuration that the client sent. */
serveFakeCodex({
  startThread(params) {
    config = params.config
  },
  runTurn(turn) {
    turn.answer(JSON.stringify({ policy: turn.params.sandboxPolicy, config }))
    turn.finish()
  }
})
