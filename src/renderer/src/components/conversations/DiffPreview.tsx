import { GitDiff } from '../GitDiff'

export function DiffPreview({ diff, file }: { diff: string; file?: string }): React.JSX.Element {
  return (
    <>
      {diff
        .split(/(?=^diff --git )/m)
        .filter(Boolean)
        .map((section, index) => {
          const name = section.match(/^diff --git a\/.+ b\/(.+)$/m)?.[1] ?? 'File'
          return (
            <div
              key={index}
              className="mb-4 min-w-0"
              ref={file === name ? (node) => node?.scrollIntoView({ block: 'start' }) : undefined}
            >
              <GitDiff diff={section} empty="No diff." fileName={name} />
            </div>
          )
        })}
    </>
  )
}
