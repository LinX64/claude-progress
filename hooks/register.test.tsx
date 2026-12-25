import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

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

const START = { cwd: '/work', surface: 'terminal', isInteractive: true } as const
const TYPED = {
  command: 'progress',
  origin: { kind: 'composer' },
  presentation: { isFullscreen: true, columns: 160 },
} as const
const PLAN = {
  tool: 'mcp__progress__plan',
  tool_use_id: 'p1',
  goal: 'Ship it',
  steps: [{ title: 'Read code', status: 'running', eta: 4 }],
} as const

function world(on: On, saved: Record<string, unknown> = {}) {
  const seen = { opened: 0, closed: 0, tools: 0 }
  mock.clock(on, { now: 1_000_000 })
  mock.store(on, saved)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('tool.register', () => {
    seen.tools += 1

    return { value: { tool: 'mcp__progress__plan' } }
  })
  on('ui.open', () => {
    seen.opened += 1

    return { value: { isPlaced: true } }
  })
  on('ui.close', () => {
    seen.closed += 1

    return { value: undefined }
  })
  on('session.cwd', () => ({ value: '/work' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('process.run', () => ({ deny: 'no processes in tests' }))
  on('tool.call', () => ({ result: {} }))

  return seen
}

test('the pane opens at the start', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)

  expect(seen.opened).toBe(1)
  expect(seen.tools).toBe(1)
})

test('a closed pane stays closed in the next session', async ($, on) => {
  const seen = world(on, { mode: 'closed' })
  await $.session.start(START)

  expect(seen.opened).toBe(0)
  expect(seen.tools).toBe(1)
})

test('a stopped mod starts nothing in the next session', async ($, on) => {
  const seen = world(on, { mode: 'off' })
  await $.session.start(START)

  expect(seen.opened).toBe(0)
  expect(seen.tools).toBe(0)
})

test('stop ends the plan, and /progress starts it again', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  await $.tool.run(PLAN)
  const stopped = await $.command.run({ ...TYPED, args: 'stop' })

  expect(stopped.text).toBe('Stopped. /progress starts it.')
  expect(seen.closed).toBe(1)
  const refused = await $.tool.run({ ...PLAN, tool_use_id: 'p2' })
  expect(String(refused.result)).toContain('stopped')

  const started = await $.command.run({ ...TYPED, args: '' })
  expect(started.text).toBe('Started.')
  expect(seen.opened).toBe(2)
  const shown = await $.tool.run({ ...PLAN, tool_use_id: 'p3' })
  expect(shown.result).toBe('Shown: 0/1 done.')
})

test('the pane has a Close and a Stop button', async ($, on) => {
  const seen = world(on)
  await $.session.start(START)
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'close' })
  expect(seen.closed).toBe(1)
  await ui.press({ key: 'stop' })
  expect(seen.closed).toBe(2)
  await ui.unmount()

  const again = await $.command.run({ ...TYPED, args: '' })
  expect(again.text).toBe('Started.')
})

test('long texts are cut, and a finished step has no note', async ($, on) => {
  world(on)
  await $.tool.run({
    ...PLAN,
    steps: [
      { title: 'Read code', status: 'done', note: 'seven files' },
      { title: 'Rewrite the whole configuration loader and its tests', status: 'running' },
    ],
  })
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ type: 'Text', text: /seven files/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /and its tests/ })).toBeUndefined()
  expect(Boolean(await ui.find({ type: 'Text', text: /Rewrite the whole.*…/ }))).toBe(true)
  await ui.unmount()
})
