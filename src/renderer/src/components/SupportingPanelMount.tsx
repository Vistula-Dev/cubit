export function SupportingPanelMount({ element }: { element: HTMLDivElement }): React.JSX.Element {
  return (
    <div
      className="h-full"
      ref={(host) => {
        if (host) host.appendChild(element)
      }}
    />
  )
}
