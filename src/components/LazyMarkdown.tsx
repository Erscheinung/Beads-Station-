// The markdown pipeline (react-markdown, unified, highlight.js) is about 750 KB
// of source. Views that sit on the startup path import this wrapper instead of
// RenderItems so the pipeline loads the first time markdown is actually shown.
// Until it arrives the text shows as plain wrapped text in the same container.
import { lazy, Suspense, type ComponentProps } from 'react'
import type { MarkdownText as Eager } from './RenderItems'

const Impl = lazy(() => import('./RenderItems').then(module => ({ default: module.MarkdownText })))

export function MarkdownText(props: ComponentProps<typeof Eager>) {
  return (
    <Suspense fallback={<div className="bs-md" style={{ whiteSpace: 'pre-wrap' }}>{props.text}</div>}>
      <Impl {...props} />
    </Suspense>
  )
}
