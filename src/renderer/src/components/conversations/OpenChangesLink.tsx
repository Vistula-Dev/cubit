import { TextLink } from '../TextLink'
import { useSupportingPanel } from '../workbench/supportingPanelContext'

/** Shows the changed files in the side panel. */
export function OpenChangesLink(): React.JSX.Element {
  const { show } = useSupportingPanel()
  return (
    <TextLink onClick={() => show({ id: 'changes', title: 'Changes', content: null })}>
      Open Changes
    </TextLink>
  )
}
