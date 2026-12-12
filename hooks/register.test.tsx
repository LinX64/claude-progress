import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'progress',
  component: 'Pane',
  requestId: 'progress',
  surface: 'terminal',
  props: {
    title: 'Progress',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('an empty pane says there is no plan', async $ => {
  const ui = await $.ui.mount(PANE)

  expect((await ui.find({ type: 'Text', text: /No plan yet/ }))?.text).toBe('No plan yet')
  await ui.unmount()
})

test('a plan draws its goal, counts and steps', async ($, on) => {
  on('clock.now', () => ({ value: 1_000_000 }))
  await $.tool.run({
    tool: 'mcp__progress__plan',
    tool_use_id: 't1',
    goal: 'Ship the ring',
    steps: [
      { title: 'Read code', status: 'done' },
      { title: 'Draw ring', status: 'running', note: 'rounded caps', eta: 4 },
      { title: 'Validate', status: 'pending', eta: 8 },
    ],
  })
  const ui = await $.ui.mount(PANE)

  expect(Boolean(await ui.find({ type: 'Text', text: /Ship the ring/ }))).toBe(true)
  expect(Boolean(await ui.find({ type: 'Text', text: /1\/3/ }))).toBe(true)
  expect(Boolean(await ui.find({ type: 'Text', text: /Draw ring/ }))).toBe(true)
  expect(Boolean(await ui.find({ type: 'Text', text: /~12m/ }))).toBe(true)
  expect(Boolean(await ui.find({ type: 'Text', text: /~4m/ }))).toBe(true)
  await ui.unmount()
})
