import { useId } from 'react'
import { useModelTargets } from '../utils/useModelTargets'
import type { StageTarget } from '../utils/useStageTarget'
import { ModelTargetSelect } from './ModelTargetSelect'

export function StageModelSelect({
  stage,
  disabled
}: {
  stage: StageTarget
  disabled: boolean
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
    />
  )
}
