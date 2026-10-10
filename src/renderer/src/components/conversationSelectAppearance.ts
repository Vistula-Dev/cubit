export const conversationSelectAppearance = {
  className: '[--combobox-chevron-color:var(--color-foreground)]',
  classNames: {
    input:
      '!border-transparent !bg-transparent !text-foreground hover:!bg-foreground/10 aria-expanded:!bg-foreground/10 focus-visible:!ring-2 focus-visible:!ring-foreground-secondary/50 disabled:!cursor-not-allowed disabled:!opacity-50 disabled:hover:!bg-transparent',
    dropdown: '!rounded-lg !border !border-foreground-secondary/40 !bg-background-secondary',
    option:
      '!rounded-md !text-foreground hover:!bg-foreground/10 data-[combobox-selected]:!bg-foreground/10 data-[checked]:!bg-foreground/20'
  }
}

export function conversationSelectWidth(label: string, paddingRem = 3): string {
  return `min(calc(${Math.max(label.length, 1)}ch + ${paddingRem}rem), 30rem)`
}
