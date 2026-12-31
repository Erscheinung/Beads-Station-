import { expect, it } from 'vitest'
import { plainText } from './plainMarkdown'

it('turns an answer into one plain line', () => {
  expect(plainText('## Done\n\nThe **header** in `a_b.css` is [tighter](x).\n\n- one\n- two\n```js\nx\n```')).toBe('Done The header in a_b.css is tighter. one two')
  expect(plainText('2 * 3 * 4 and snake_case stay')).toBe('2 * 3 * 4 and snake_case stay')
})
