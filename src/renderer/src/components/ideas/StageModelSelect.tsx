import { useId } from 'react'
import { useModelTargets } from '../modelTargets/useModelTargets'
import type { StageTarget } from './useStageTarget'
import { ModelTargetSelect } from '../modelTargets/ModelTargetSelect'

export function StageModelSelect({
  stage,
  disabled,
  triggerRef
}: {
  stage: StageTarget
  disabled: boolean
  triggerRef?: React.Ref<HTMLButtonElement>
}): React.JSX.Element {
  const id = useId()
  const targets = useModelTargets()
  return (
    <ModelTargetSelect
      id={id}
      active={false}
      disabled={disabled}
      showLabels={false}
      selected={stage.target}
      targets={targets}
      onSelect={stage.select}
      triggerRef={triggerRef}
    />
  )
}
