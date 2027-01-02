import { app } from '../support/app'
import { createRepository } from '../support/repository'
import { openLinkedSpecification } from '../support/steps'

/** Show a Specification with 40 requirements, of which R-014 has evidence and links. */
export async function openDemo(): Promise<void> {
  await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1600, 950))
  await openLinkedSpecification(await createRepository())
}
