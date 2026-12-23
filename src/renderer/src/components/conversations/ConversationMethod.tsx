import { Stack, Text } from '@mantine/core'
import type { SkillMethod } from '../../../../shared/skillMethods'

export function ConversationMethod({ method }: { method?: SkillMethod }): React.JSX.Element | null {
  if (!method?.selected.length) return null
  return (
    <details className="rounded-lg border border-foreground-secondary/30 p-3 text-foreground">
      <summary className="cursor-pointer">
        Pinned method · {method.slot ?? 'direct mentions'} ·{' '}
        {method.presetRevision ? `preset revision ${method.presetRevision}` : 'manual selection'}
      </summary>
      <Stack gap="xs" mt="sm">
        {method.selected.map((skill) => (
          <details key={skill.id}>
            <summary className="cursor-pointer">
              {skill.name} · {skill.scope} ·{' '}
              {method.inputs.includes(skill.id) ? 'selected input' : 'captured helper'} ·{' '}
              {method.dispatched.includes(skill.id)
                ? 'explicitly dispatched'
                : 'selected; dispatch unconfirmed'}
            </summary>
            <Text size="xs" className="break-all !text-foreground-secondary">
              {skill.path} · content {skill.digest}
            </Text>
            {skill.files.map((file) => (
              <details key={file.path}>
                <summary className="cursor-pointer break-all">{file.path}</summary>
                <pre className="whitespace-pre-wrap break-words text-xs">{file.content}</pre>
              </details>
            ))}
          </details>
        ))}
        <Text size="xs" className="!text-foreground-secondary">
          Runtime activation is not reported by this integration. Native dispatch does not prove
          activation.
        </Text>
      </Stack>
    </details>
  )
}
