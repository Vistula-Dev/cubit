let received = false
const receive = (): void => {
  received = true
}
for (const type of ['pointerdown', 'keydown'])
  window.addEventListener(type, receive, { capture: true, once: true })

/** Whether the user has clicked or typed in this window since it loaded. */
export function hasUserInput(): boolean {
  return received
}
