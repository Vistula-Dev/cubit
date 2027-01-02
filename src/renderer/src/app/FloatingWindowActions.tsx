import { Button, Tooltip } from '@mantine/core'
import { ArrowUUpLeftIcon, HouseIcon } from '@phosphor-icons/react'
import { IconButton } from '../components/IconButton'
import { useWorkbenchCommand } from '../components/workbench/useWorkbenchCommands'
import { workbenchCommands } from '../components/workbench/WorkbenchCommands'

const returnLabel = workbenchCommands.getDefinition('file.returnMain').label
export function FloatingWindowActions(): React.JSX.Element {
  const command = useWorkbenchCommand('file.returnMain')
  return (
    <div className="flex shrink-0 items-center gap-1 [app-region:no-drag]">
      <IconButton
        label={workbenchCommands.getDefinition('file.openMain').label}
        icon={<HouseIcon size={17} aria-hidden />}
        onClick={() => workbenchCommands.execute('file.openMain')}
      />
      <Tooltip label={returnLabel}>
        <Button
          size="compact-xs"
          variant="subtle"
          className="!text-foreground hover:!bg-background disabled:!text-foreground-secondary"
          disabled={!command?.enabled}
          onClick={() => workbenchCommands.execute('file.returnMain')}
          aria-label={returnLabel}
        >
          <ArrowUUpLeftIcon size={15} aria-hidden />
          <span className="ml-1 hidden min-[760px]:inline">{returnLabel}</span>
        </Button>
      </Tooltip>
    </div>
  )
}
