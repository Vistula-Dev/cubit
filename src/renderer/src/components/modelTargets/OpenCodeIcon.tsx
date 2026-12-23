import logo from '../../assets/opencode-logo.svg'

/** OpenCode's logo mark, drawn in the current text colour and sized like a Phosphor icon. */
export function OpenCodeIcon({ size = 16 }: { size?: number }): React.JSX.Element {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 bg-current"
      // The mark keeps its fixed 4:5 brand proportions.
      style={{ width: size * 0.8, height: size, mask: `url(${logo}) center / contain no-repeat` }}
    />
  )
}
