export const conversationSelectAppearance = {
  className: '[--combobox-chevron-color:var(--color-foreground)]',
  classNames: {
    input: '!border-transparent !bg-transparent !text-foreground',
    dropdown: '!border !border-foreground-secondary !bg-background-secondary'
  }
}

export function conversationSelectWidth(label: string, paddingRem = 3): string {
  return `min(calc(${Math.max(label.length, 1)}ch + ${paddingRem}rem), 30rem)`
}
