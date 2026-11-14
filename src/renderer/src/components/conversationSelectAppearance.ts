export const conversationSelectOpenClassName =
  'aria-expanded:!bg-background aria-expanded:!font-semibold aria-expanded:!ring-0 aria-expanded:!ring-foreground-secondary/50 aria-expanded:focus-visible:!ring-0'

export const conversationSelectAppearance = {
  className: '[--combobox-chevron-color:var(--color-foreground)]',
  classNames: {
    input: `!rounded-lg !border-transparent !bg-transparent !font-normal !text-foreground ${conversationSelectOpenClassName} focus-visible:!ring-2 focus-visible:!ring-foreground-secondary/50 disabled:!cursor-not-allowed disabled:!opacity-50`,
    dropdown: '!rounded-lg !border !border-foreground-secondary/40 !bg-background',
    option:
      '!rounded-md !text-foreground hover:!bg-foreground/10 data-[combobox-selected]:!bg-foreground/10 data-[checked]:!bg-foreground/20'
  }
}

export function conversationSelectWidth(label: string, paddingRem = 3): string {
  return `min(calc(${Math.max(label.length, 1)}ch + ${paddingRem}rem), 30rem)`
}
