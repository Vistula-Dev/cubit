import { Button } from '@mantine/core'
import { ArrowLeftIcon } from '@phosphor-icons/react'

interface BackButtonProps {
  children: React.ReactNode
  onClick: () => void
}

export function BackButton({ children, onClick }: BackButtonProps): React.JSX.Element {
  return (
    <Button
      className="w-fit self-start hover:!bg-background-secondary"
      leftSection={<ArrowLeftIcon aria-hidden size={16} />}
      onClick={onClick}
      style={{ color: 'var(--color-foreground)' }}
      variant="transparent"
    >
      {children}
    </Button>
  )
}
