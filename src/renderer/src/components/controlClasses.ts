/** Mantine overrides that give controls the theme's colors. */
export const buttonClass =
  '!bg-foreground !text-background disabled:!opacity-50 aria-disabled:!opacity-50'
export const secondaryClass =
  '!bg-background-secondary !text-foreground hover:!bg-background disabled:!opacity-50 aria-disabled:!opacity-50'
export const checkboxClasses = {
  label: '!text-foreground',
  input: '!bg-background !border-foreground-secondary',
  icon: '!text-foreground'
}
export const inputClasses = {
  input: '!bg-background !text-foreground !border-foreground-secondary/40',
  label: '!text-foreground',
  description: '!text-foreground-secondary',
  dropdown: '!bg-background !text-foreground',
  option: '!text-foreground'
}
