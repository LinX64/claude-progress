import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren } from 'claude-code'

import type { Activity, Ask, Desk, Heat, HeatLevel, Job, Mode, Plan, Pr, Step, StepStatus } from '../types'

const PANE = 'progress'
const TOOL = 'mcp__progress__plan'
const FEED_MAX = 60
const JOBS_MAX = 12
const DESK_EVERY = 15_000
const PRS_EVERY = 60_000
const JOB_KEEP = 120_000
const JOB_STALE = 6 * 3_600_000
const CALL_STALE = 30 * 60_000
const BUILD_KEEP = 30 * 60_000
const LONG_TURN = 120_000
const VIEWER = 'http://127.0.0.1:9999/'
const COL = 7
const MODE = 'mode'
const NOTE_MAX = 28
const NAME_MAX = 32
const ASK_MAX = 60
const ROW_MAX = 40

const EMPTY: Plan = { goal: '', steps: [], startedAt: 0 }
const NO_HEAT: Heat = { level: 'calm', pressure: '', load: 0, loads: [], hot: [], gradle: 0, sims: 0, emus: 0 }
const NO_DESK: Desk = {
  repo: '',
  branch: '',
  dirty: 0,
  ahead: 0,
  behind: 0,
  buildTasks: '',
  buildStartedAt: 0,
  buildFinishedAt: 0,
  phones: 0,
  phone: '',
  isViewerUp: false,
}
const NO_ASK: Ask = { text: '', at: 0 }

const plan = atom({ plugin: 'progress', key: 'plan' } as const, EMPTY, { shape: 'plan-2' })
const feed = atom({ plugin: 'progress', key: 'feed' } as const, [] as Activity[], { shape: 'feed-2' })
const turnStart = atom({ plugin: 'progress', key: 'turnStart' } as const, 0, { shape: 'turn-1' })
const tick = atom({ plugin: 'progress', key: 'tick' } as const, 0)
const heat = atom({ plugin: 'progress', key: 'heat' } as const, NO_HEAT, { shape: 'heat-1' })
const desk = atom({ plugin: 'progress', key: 'desk' } as const, NO_DESK, { shape: 'desk-2' })
const prs = atom({ plugin: 'progress', key: 'prs' } as const, [] as Pr[], { shape: 'prs-1' })
const jobs = atom({ plugin: 'progress', key: 'jobs' } as const, [] as Job[], { shape: 'jobs-1' })
const ask = atom({ plugin: 'progress', key: 'ask' } as const, NO_ASK, { shape: 'ask-1' })
const mode = atom({ plugin: 'progress', key: 'mode' } as const, '' as Mode | '', { shape: 'mode-1' })

const COLOR: Record<StepStatus, string> = {
  done: 'success',
  running: 'claude',
  pending: 'inactive',
  blocked: 'warning',
}
const HEAT_COLOR: Record<HeatLevel, string> = { calm: 'success', warm: 'warning', hot: 'error' }
const MODEL_COLOR: Record<string, string> = { Fable: 'warning', Opus: 'permission', Sonnet: 'suggestion', Haiku: 'success' }
const BG_KIND: Record<string, Job['kind']> = { Bash: 'shell', Monitor: 'monitor', Workflow: 'flow' }
const HIDDEN_ROWS_KEEP = new Set(['AskUserQuestion', 'ExitPlanMode'])
const SPARK = '▁▂▃▄▅▆▇█'

const GUIDANCE = [
  'The user runs a "progress" mod that draws your work visually beside the chat: a step checklist with timers, the current step and the agents running (never raw commands). Tool rows are hidden from the chat.',
  `For any task with 2 or more steps, call ${TOOL} before starting, with a goal of at most 5 words and 3-7 steps (titles of 2-3 words), and always give every step an eta: your honest estimate in minutes. Call it again, with the full list, each time a step starts, finishes or gets blocked. Exactly one step is "running" while you work. Add a note only for a blocker or a result that matters, at most 4 words.`,
  'The user finds long chat text tiring. The pane already shows what you do, so chat text is minimal: no narration between tool calls, no restating the plan, no explaining what you are about to do. A final reply is at most 3 short lines (result, then a blocker or one question). Use ✓ ✗ ⚠ marks instead of sentences.',
].join('\n')

const STOPPED = `The user stopped the progress mod. Do not call ${TOOL} again and ignore its instructions, including those about short chat text: nothing is drawn beside the chat and tool rows show again.`
const REFUSED = 'The user stopped the progress mod. Do not call this tool again.'
const STARTED = `The user started the progress mod again. Its instructions apply from now on: call ${TOOL} for any task with 2 or more steps.\n${GUIDANCE}`

const SCHEMA = {
  type: 'object',
  properties: {
    goal: { type: 'string', description: 'The whole task in at most 5 words.' },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '2-3 words.' },
          status: { type: 'string', enum: ['pending', 'running', 'done', 'blocked'] },
          note: { type: 'string', description: 'Optional: blocker or result, at most 4 words.' },
          eta: { type: 'number', description: 'Estimated minutes this step takes. Always give one.' },
        },
        required: ['title', 'status'],
      },
    },
  },
  required: ['steps'],
}

const PATHS = 'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/Library/Android/sdk/platform-tools"'
const DESK_SCRIPT = [
  PATHS,
  'echo @therm; pmset -g therm 2>/dev/null',
  'echo @load; sysctl -n vm.loadavg 2>/dev/null',
  'echo @ps; ps -Ao pcpu=,comm= -r 2>/dev/null | head -4',
  "echo @gd; pgrep -f '[G]radleDaemon' | wc -l",
  "echo @sim; pgrep -f '[l]aunchd_sim' | wc -l",
  "echo @emu; pgrep -f '[q]emu-system' | wc -l",
  "echo @gw; ps -Ao etime=,command= 2>/dev/null | grep '[g]radle-wrapper.jar' | head -1",
  "echo @adb; pgrep -x adb >/dev/null 2>&1 && adb devices -l 2>/dev/null | awk '/ device /{m=$1; for(i=1;i<=NF;i++) if($i ~ /^model:/) m=substr($i,7); print m}'",
  'echo @port; nc -z -G 1 127.0.0.1 9999 >/dev/null 2>&1 && echo up',
  'echo @top; git rev-parse --show-toplevel 2>/dev/null',
  'echo @git; git status --porcelain=v2 --branch 2>/dev/null | head -300',
].join('\n')
const GH_SCRIPT = `${PATHS}; command -v gh >/dev/null 2>&1 || exit 127; exec gh "$@"`
const GH_FIELDS = 'number,title,headRefName,baseRefName,mergeStateStatus,statusCheckRollup,isDraft,body'
const GH_JQ =
  '[.[]|{n:.number,t:.title,h:.headRefName,b:.baseRefName,m:.mergeStateStatus,d:.isDraft,' +
  'x:([(.body // "")|scan("- \\\\[[xX]\\\\]")]|length),o:([(.body // "")|scan("- \\\\[ \\\\]")]|length),' +
  'c:[.statusCheckRollup[]?|(.conclusion // .state // .status // "")]}]'

type Chip = { rank: number; text: string; color?: string; isDim?: boolean }
type Run = { text: string; color: string }

let chosen: Mode | '' = ''
let ticker: { cancel: () => void } | undefined
let isTurnLive = false
let isDeskBusy = false
let isPrsBusy = false
let hasGh = true
let deskAt = 0
let prsAt = 0
const ended = new Map<string, string>()

function startTicker($: EngineInterface): void {
  if (ticker) {
    return
  }
  ticker = $.clock.every(1000, () => {
    void beat($)
  })
}

function stopTicker(): void {
  ticker?.cancel()
  ticker = undefined
}

async function beat($: EngineInterface): Promise<void> {
  if (isOff()) {
    stopTicker()

    return
  }
  try {
    const now = await $.clock.now()
    await update($, tick, () => now)
    await settleJobs($, now)
    if (isOff()) {
      return
    }
    poll($, now)
    if (!isTurnLive && !(await read($, jobs)).some(j => j.state === 'run')) {
      stopTicker()
    }
  } catch {
    stopTicker()
  }
}

function poll($: EngineInterface, now: number): void {
  if (now - deskAt >= DESK_EVERY) {
    deskAt = now
    void pollDesk($, now)
  }
  if (now - prsAt >= PRS_EVERY) {
    prsAt = now
    void pollPrs($)
  }
}

function differs(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) !== JSON.stringify(b)
}

async function pollDesk($: EngineInterface, now: number, isAutomatic = true): Promise<void> {
  if (isDeskBusy) {
    return
  }
  isDeskBusy = true
  try {
    const ran = await $.process.run(['/bin/sh', '-c', DESK_SCRIPT], { timeoutMs: 8000 })
    const sec = sections(ran.stdout)
    if (isAutomatic && isOff()) {
      return
    }
    const before = await read($, heat)
    const after = heatOf(sec, before)
    {
      const value = after
      if (differs(await read($, heat), value)) {
        await update($, heat, () => value)
      }
    }
    {
      const value = deskOf(sec, await read($, desk), now)
      if (differs(await read($, desk), value)) {
        await update($, desk, () => value)
      }
    }
    if (isAutomatic && after.level === 'hot' && before.level !== 'hot') {
      const top = after.hot[0]
      $.ui.toast(`Heat: load ${after.load.toFixed(1)}${top ? ` · ${top.name} ${top.cpu}%` : ''}`)
    }
  } catch {
    deskAt = now
  } finally {
    isDeskBusy = false
  }
}

async function pollPrs($: EngineInterface): Promise<void> {
  if (isPrsBusy || !hasGh || isOff()) {
    return
  }
  isPrsBusy = true
  try {
    if ((await read($, desk)).repo === '') {
      return
    }
    const ran = await $.process.run(
      ['/bin/sh', '-c', GH_SCRIPT, 'gh', 'pr', 'list', '--limit', '12', '--json', GH_FIELDS, '--jq', GH_JQ],
      { timeoutMs: 20_000 },
    )
    if (ran.exitCode === 127) {
      hasGh = false
    } else if (ran.exitCode === 0) {
      {
        const value = prsOf(ran.stdout)
        if (differs(await read($, prs), value)) {
          await update($, prs, () => value)
        }
      }
    }
  } catch {
    hasGh = hasGh && true
  } finally {
    isPrsBusy = false
  }
}

async function settleJobs($: EngineInterface, now: number): Promise<void> {
  const marks = new Map(ended)
  ended.clear()
  const list = await read($, jobs)
  const isGone = (j: Job) => (j.state === 'run' ? now - j.startedAt > JOB_STALE : now - j.endedAt > JOB_KEEP)
  const isMarked = (j: Job) => j.state === 'run' && marks.has(j.id)
  if (!list.some(j => isMarked(j) || isGone(j))) {
    return
  }
  await update($, jobs, all =>
    all
      .map(j => (isMarked(j) ? { ...j, state: marks.get(j.id) === 'completed' ? 'ok' : 'fail', endedAt: now } as Job : j))
      .filter(j => !isGone(j)),
  )
}

async function reopenJob($: EngineInterface, to: string, now: number): Promise<void> {
  const isHit = (j: Job) => j.kind === 'agent' && (j.id === to || j.name === to)
  const list = await read($, jobs)
  if (!list.some(isHit)) {
    return
  }
  list.filter(isHit).forEach(j => ended.delete(j.id))
  await update($, jobs, all => all.map(j => (isHit(j) ? ({ ...j, state: 'run', startedAt: now, endedAt: 0 } as Job) : j)))
  startTicker($)
}

async function addJob($: EngineInterface, job: Job): Promise<void> {
  await update($, jobs, all => [...all.filter(j => j.id !== job.id), job].slice(-JOBS_MAX))
  startTicker($)
}

async function alert($: EngineInterface, text: string): Promise<void> {
  try {
    const sent = await $.ui.notify(text, { title: 'Claude' })
    if (!sent.isSent) {
      $.ui.toast(text)
    }
  } catch {
    $.ui.toast(text)
  }
}

function isOff(): boolean {
  return chosen === 'off'
}

function tell($: EngineInterface, text: string): void {
  $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(() => undefined)
}

async function setMode($: EngineInterface, value: Mode): Promise<void> {
  chosen = value
  await update($, mode, () => value)
  try {
    await $.store.set(MODE, value)
  } catch {
    return
  }
}

async function loadMode($: EngineInterface): Promise<void> {
  const held = await read($, mode)
  if (held !== '') {
    chosen = held

    return
  }
  try {
    const saved = await $.store.get(MODE)
    chosen = saved === 'closed' || saved === 'off' ? saved : 'on'
  } catch {
    chosen = 'on'
  }
  await update($, mode, () => chosen)
}

async function keepMode($: EngineInterface): Promise<void> {
  if (chosen !== '' && (await read($, mode)) !== chosen) {
    await update($, mode, () => chosen)
  }
}

async function showPane($: EngineInterface): Promise<void> {
  const isRestart = isOff()
  await setMode($, 'on')
  if (isRestart) {
    tell($, STARTED)
  }
  await $.ui.open({ id: PANE, title: 'Progress' })
}

async function closePane($: EngineInterface): Promise<void> {
  await setMode($, 'closed')
  await $.ui.close({ id: PANE })
}

async function stopAll($: EngineInterface): Promise<void> {
  await setMode($, 'off')
  tell($, STOPPED)
  isTurnLive = false
  stopTicker()
  ended.clear()
  await update($, turnStart, () => 0)
  await update($, plan, () => EMPTY)
  await update($, feed, () => [])
  await update($, jobs, () => [])
  await update($, ask, () => NO_ASK)
  await $.store.delete(CARRY).catch(() => undefined)
  await $.ui.close({ id: PANE })
}

async function registerPlan($: EngineInterface): Promise<void> {
  await $.tool.register({
    name: 'plan',
    description:
      'Show the user the plan as a live visual checklist. Send the full step list every call; mark exactly one step running while working.',
    inputSchema: SCHEMA,
    isDeferred: false,
    isReadOnly: true,
    isConcurrencySafe: true,
  })
}

async function resumeTurn($: EngineInterface): Promise<void> {
  const now = await $.clock.now()
  isTurnLive = true
  await update($, turnStart, at => at || now)
  await update($, tick, () => now)
  startTicker($)
}

const CARRY = 'carry'
const CARRY_KEEP = 2 * 3_600_000

type Carry = { cwd: string; at: number; plan: Plan; feed: Activity[]; jobs: Job[] }

async function saveCarry($: EngineInterface): Promise<void> {
  try {
    const carry: Carry = {
      cwd: await $.session.cwd(),
      at: await $.clock.now(),
      plan: await read($, plan),
      feed: await read($, feed),
      jobs: await read($, jobs),
    }
    await $.store.set(CARRY, carry)
  } catch {
    return
  }
}

async function restoreCarry($: EngineInterface): Promise<void> {
  if (isOff()) {
    return
  }
  try {
    const carry = (await $.store.get(CARRY)) as Carry | undefined
    if (!carry) {
      return
    }
    const now = await $.clock.now()
    const isMine = carry.cwd === (await $.session.cwd()) && now - carry.at < CARRY_KEEP
    if (!isMine || isOff()) {
      return
    }
    await $.store.delete(CARRY)
    if ((await read($, plan)).steps.length === 0 && carry.plan.steps.length > 0) {
      await update($, plan, () => carry.plan)
    }
    if ((await read($, feed)).length === 0 && carry.feed.length > 0) {
      await update($, feed, () => carry.feed)
    }
    if ((await read($, jobs)).length === 0 && carry.jobs.length > 0) {
      await update($, jobs, () => carry.jobs)
    }
    if (carry.jobs.some(j => j.state === 'run')) {
      await update($, tick, () => now)
      startTicker($)
    }
    if (chosen === 'on') {
      void $.ui.open({ id: PANE, title: 'Progress' })
    }
  } catch {
    return
  }
}

export const register: Register = on => {
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      await saveCarry($)
    }

    return next(e)
  })

  on('session.start', async ($, e, next) => {
    await loadMode($)
    await $.command.register({
      name: 'progress',
      description: 'Open the progress pane, close it, or stop the mod',
      argumentHint: 'close | stop',
      immediate: true,
    })
    await $.command.register({ name: 'heat', description: 'Refresh the heat status' })
    await registerPlan($)
    await update($, tick, () => 0)
    await restoreCarry($)
    if (chosen === 'on') {
      void $.ui.open({ id: PANE, title: 'Progress' })
    }

    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    const out = await next(e)
    if (e.id === PANE && e.origin.kind === 'person' && !isOff()) {
      await setMode($, 'closed')
    }

    return out
  })

  on('command.run', { command: 'progress' }, async ($, e) => {
    const word = e.args.trim().toLowerCase()
    if (word === 'close') {
      if (isOff()) {
        return { text: 'Already stopped.' }
      }
      await closePane($)

      return { text: 'Closed. /progress opens it.' }
    }
    if (word === 'stop') {
      if (isOff()) {
        return { text: 'Already stopped.' }
      }
      await stopAll($)

      return { text: 'Stopped. /progress starts it.' }
    }
    if (word !== '') {
      return { text: 'Use /progress, /progress close or /progress stop.' }
    }
    const isRestart = isOff()
    await showPane($)
    void pollDesk($, await $.clock.now())

    return { text: isRestart ? 'Started.' : 'Opened.' }
  })

  on('command.run', { command: 'heat' }, async $ => {
    if (chosen === 'on') {
      await showPane($)
    }
    await pollDesk($, await $.clock.now(), false)
    const now = await read($, heat)

    return { text: `Heat: ${now.pressure || 'nominal'}, load ${now.load.toFixed(1)}.` }
  })

  on('prompt.compose', async ($, e, next) => {
    const out = await next(e)
    if (isOff()) {
      return out
    }

    return { sections: [...out.sections, { id: 'progress:guidance', text: GUIDANCE, scope: 'session' }] }
  })

  on('prompt.submit', async ($, e, next) => {
    await keepMode($)
    if (isOff()) {
      return next(e)
    }
    await restoreCarry($)
    const now = await $.clock.now()
    isTurnLive = true
    await update($, turnStart, () => now)
    await update($, tick, () => now)
    {
      const value = NO_ASK
      if (differs(await read($, ask), value)) {
        await update($, ask, () => value)
      }
    }
    const current = await read($, plan)
    if (current.steps.length > 0 && current.steps.every(s => s.status === 'done')) {
      await update($, plan, () => EMPTY)
    }
    startTicker($)
    poll($, now)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (isOff()) {
      return next(e)
    }
    const now = await $.clock.now()
    if (e.agentId !== undefined) {
      ended.set(e.agentId, e.reason === 'answer' ? 'completed' : 'failed')
      await settleJobs($, now)

      return next(e)
    }
    isTurnLive = false
    await update($, tick, () => now)
    await update($, turnStart, () => 0)
    await update($, feed, list => list.map(a => (a.state === 'run' && !a.isSub ? { ...a, state: 'ok' } : a)))
    const question = questionOf(e.answer)
    {
      const value = question ? { text: question, at: now } : NO_ASK
      if (differs(await read($, ask), value)) {
        await update($, ask, () => value)
      }
    }
    const p = await read($, plan)
    const blocked = p.steps.find(s => s.status === 'blocked')
    const took = e.durationMs
    const why = blocked
      ? `⚠ ${cut(blocked.title, NAME_MAX)}`
      : question
        ? `? ${cut(question, ASK_MAX)}`
        : took > LONG_TURN && e.reason === 'answer'
          ? `✓ ${cut(p.goal, NAME_MAX) || 'Done'} · ${clock(took)}`
          : ''
    if (why && e.reason !== 'aborted') {
      void alert($, why)
    }
    if (!(await read($, jobs)).some(j => j.state === 'run')) {
      stopTicker()
    }

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const out = await next(e)
    if (isOff()) {
      return out
    }
    const made = out as { agentId?: unknown; model?: unknown }
    if (typeof made.agentId === 'string') {
      const now = await $.clock.now()
      await addJob($, {
        id: made.agentId,
        kind: 'agent',
        name: oneLine(e.description, 48),
        model: modelChip(typeof made.model === 'string' ? made.model : (e.model ?? '')),
        state: 'run',
        startedAt: now,
        endedAt: 0,
      })
    }

    return out
  })

  on('tool.run', { tool: TOOL }, async ($, e) => {
    if (isOff()) {
      return { result: REFUSED }
    }
    await restoreCarry($)
    const input = e as unknown as { goal?: unknown; steps?: unknown }
    const now = await $.clock.now()
    const prev = await read($, plan)
    const isNewGoal = typeof input.goal === 'string' && input.goal !== prev.goal
    const steps = timeSteps(cleanSteps(input.steps), prev.steps, now)
    const isCarried = steps.some(s => prev.steps.some(o => o.title === s.title))
    const goal = typeof input.goal === 'string' ? input.goal : prev.goal
    const startedAt = (isNewGoal && !isCarried) || prev.startedAt === 0 ? now : prev.startedAt
    if (isOff()) {
      return { result: REFUSED }
    }
    await update($, plan, () => ({ goal, steps, startedAt }))
    await update($, tick, () => now)
    const done = steps.filter(s => s.status === 'done').length

    return { result: `Shown: ${done}/${steps.length} done.` }
  })

  on('tool.call', async ($, e, next) => {
    if (isOff()) {
      return next(e)
    }
    if (e.agentId === undefined && next.origin.plugin === 'engine' && !isTurnLive) {
      await resumeTurn($)
    }
    if (e.tool === TOOL) {
      return next(e)
    }
    const input = e as unknown as Record<string, unknown>
    const now = await $.clock.now()
    const item: Activity = {
      id: e.tool_use_id,
      tool: e.tool,
      label: describe(e.tool, input),
      isSub: e.agentId !== undefined,
      state: 'run',
      startedAt: now,
      ms: 0,
    }
    await update($, feed, list => [...list, item].slice(-FEED_MAX))
    if (e.tool === 'SendMessage' && typeof input.to === 'string') {
      await reopenJob($, input.to, now)
    }
    if (e.tool === 'AskUserQuestion') {
      {
        const value = { text: firstQuestion(input), at: now }
        if (differs(await read($, ask), value)) {
          await update($, ask, () => value)
        }
      }
    }
    const ran = await next(e)
    const end = await $.clock.now()
    const isFail = ran.deny !== undefined || ran.isError === true
    await update($, feed, list =>
      list.map(one => (one.id === item.id ? { ...one, state: isFail ? 'fail' : 'ok', ms: end - one.startedAt } : one)),
    )
    if (e.tool === 'AskUserQuestion') {
      {
        const value = NO_ASK
        if (differs(await read($, ask), value)) {
          await update($, ask, () => value)
        }
      }
    }
    if (isOff()) {
      return ran
    }
    const kind = BG_KIND[e.tool]
    const taskId = backgroundId(ran.result)
    if (kind && taskId && !isFail) {
      await addJob($, { id: taskId, kind, name: item.label, model: '', state: 'run', startedAt: now, endedAt: 0 })
    }
    if (e.tool === 'TaskStop' && typeof input.task_id === 'string') {
      ended.set(input.task_id, 'killed')
      await settleJobs($, end)
    }

    return ran
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const task = e.props.task
    if (task?.id && task.status && !isOff()) {
      ended.set(task.id, task.status)
    }

    return next(e)
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const row = e.props
    if ((await read($, mode)) === 'off' || isOff() || row.isExpanded === true || HIDDEN_ROWS_KEEP.has(row.tool)) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    if (!row.isErrored || row.tool === TOOL) {
      return <Box />
    }

    return (
      <Text color="error" wrap="truncate-end">
        ✗ {cut(describe(row.tool, (row.input ?? {}) as Record<string, unknown>), ROW_MAX)}
      </Text>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, mode)) === 'off' || isOff()) {
      return next(e)
    }
    const p = await read($, plan)
    const now = await read($, tick)
    const live = liveOf(await read($, feed), now)
    const chips = chipsOf(
      {
        ask: await read($, ask),
        heat: await read($, heat),
        desk: await read($, desk),
        prs: await read($, prs),
        jobs: await read($, jobs),
      },
      now,
    ).slice(0, 1)
    const isLive = (await read($, turnStart)) > 0
    if (p.steps.length === 0 && live.length === 0 && chips.length === 0 && !isLive) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    const total = totalEta(p, now)
    const done = p.steps.filter(s => s.status === 'done').length
    const isAllDone = p.steps.length > 0 && done === p.steps.length
    const blocked = p.steps.find(s => s.status === 'blocked')
    const step = p.steps.find(s => s.status === 'running')

    return (
      <Box flexDirection="column" paddingX={1}>
        <Text wrap="truncate-end">
          {p.steps.length > 0 &&
            track(p.steps).map((cell, i) => (
              <Text key={`t${i}`} color={cell.color}>
                {cell.text}
              </Text>
            ))}
          {isAllDone && (
            <Text color="success" bold>
              {' '}✓ {cut(p.goal, NAME_MAX) || 'Done'}
            </Text>
          )}
          {isAllDone && <Text dimColor> {clock(endOf(p) - p.startedAt)}</Text>}
          {!isAllDone && p.steps.length > 0 && (
            <Text dimColor>
              {' '}
              {String(done).padStart(String(p.steps.length).length)}/{p.steps.length}
              {total ? ` ${total}` : ''}
            </Text>
          )}
          {!isAllDone && blocked && (
            <Text color="warning" bold>
              {' '}⚠ {cut(blocked.title, NAME_MAX)}
            </Text>
          )}
          {!isAllDone && !blocked && step && (
            <Text color="claude" bold>
              {' '}
              {cut(step.title, NAME_MAX)}
            </Text>
          )}
          {!isAllDone && !blocked && step?.startedAt && now > 0 ? <Text dimColor> {clock(now - step.startedAt)}</Text> : ''}
          {chips.map((chip, i) => (
            <Text key={`c${i}`} color={chip.color} dimColor={chip.isDim === true}>
              {' '}
              {i === 0 && p.steps.length > 0 ? '· ' : ''}
              {chip.text}
            </Text>
          ))}
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Link, Button } = $.ui.resolve(e)
    const p = await read($, plan)
    const now = await read($, tick)
    const h8 = await read($, heat)
    const d = await read($, desk)
    const pulls = await read($, prs)
    const work = (await read($, jobs)).filter(isTask).filter(j => j.state === 'run' || now - j.endedAt <= JOB_KEEP || now === 0)
    const q = await read($, ask)
    const live = liveOf(await read($, feed), now)
    const turn = await read($, turnStart)
    const isLive = turn > 0
    const wide = Math.max(16, e.props.bodyColumns - 2)
    const pulse = Math.floor(now / 1000) % 2 === 0
    const phase = isLive ? Math.floor(now / 1000) : 0
    const n = p.steps.length
    const done = p.steps.filter(s => s.status === 'done').length
    const isDone = n > 0 && done === n
    const building = d.buildStartedAt > 0 && d.buildFinishedAt === 0
    const failing = pulls.filter(pr => pr.ci === 'fail')
    const hottest = h8.hot[0]

    const row = (key: string, body: RenderChildren, right = '', color?: string) => (
      <Box key={key} width={wide} gap={1}>
        <Box flexGrow={1} flexShrink={1}>
          <Text wrap="truncate-end">{body}</Text>
        </Box>
        {right !== '' && (
          <Box width={COL} flexShrink={0}>
            <Text color={color} dimColor={color === undefined} wrap="truncate-end">
              {right.padStart(COL)}
            </Text>
          </Box>
        )}
      </Box>
    )

    const isNarrow = wide < 44
    const count = n > 0 && !isDone ? ` ${done}/${n}` : ''
    const goalMax = Math.max(4, Math.min(NAME_MAX, wide - (isNarrow ? 6 : 17) - count.length - (isDone ? 2 : 0)))
    const title = isDone ? (
      <Text color="success" bold>
        ✓ {cut(p.goal, goalMax) || 'Done'}
      </Text>
    ) : n > 0 ? (
      <Text>
        <Text bold>{cut(p.goal, goalMax) || 'Plan'}</Text>
        <Text dimColor>{count}</Text>
      </Text>
    ) : isLive ? (
      <Text color="claude" bold>
        Working
      </Text>
    ) : (
      <Text dimColor>No plan yet</Text>
    )
    const barRight = isDone ? clock(endOf(p) - p.startedAt) : n > 0 ? totalEta(p, now) : clock(Math.max(0, now - turn))
    const bar =
      (n > 0 || isLive) &&
      row(
        'bar',
        progressLine(p.steps, Math.max(4, wide - COL - 1), phase, isLive, etaFill(p, now)).map((run, i) => (
          <Text key={`r${i}`} color={run.color}>
            {run.text}
          </Text>
        )),
        barRight,
      )

    const needs = (q.text !== '' || h8.level === 'hot' || failing.length > 0) && (
      <Box flexDirection="column">
        {q.text !== '' &&
          row(
            'q',
            <Text color="warning" bold>
              ? {cut(q.text, ASK_MAX)}
            </Text>,
          )}
        {h8.level === 'hot' &&
          row(
            'h',
            <Text color="error">
              ● Hot · load {h8.load.toFixed(1)}
              {hottest ? ` · ${hottest.name}` : ''}
            </Text>,
            hottest ? `${hottest.cpu}%` : '',
            'error',
          )}
        {failing.map(pr => row(`f${pr.n}`, <Text color="error">✗ PR #{pr.n} CI failed</Text>))}
      </Box>
    )

    const stepper = p.steps.map((s, i) => {
      const isRun = s.status === 'running'
      const isBlock = s.status === 'blocked'
      const ahead = isRun ? etaLeft(s, now) : undefined
      const right =
        ahead !== undefined
          ? `${ahead < 0 ? '+' : '~'}${brief(Math.abs(ahead))}`
          : s.status === 'pending'
            ? s.eta !== undefined
              ? `~${brief(s.eta * 60_000)}`
              : ''
            : stepTime(s, now).trim()

      return row(
        `s${i}`,
        <Text>
          <Text color={COLOR[s.status]} bold={isRun || isBlock}>
            {s.status === 'done' ? '✓' : mark(s.status, pulse)}{' '}
          </Text>
          <Text color={isRun ? 'claude' : isBlock ? 'warning' : undefined} bold={isRun || isBlock} dimColor={!isRun && !isBlock}>
            {cut(s.title, NAME_MAX)}
          </Text>
          {(isRun || isBlock) && noteOf(s) ? <Text dimColor> {noteOf(s)}</Text> : ''}
        </Text>,
        right,
        ahead !== undefined && ahead < 0 ? 'warning' : undefined,
      )
    })

    const running = work.filter(j => j.state === 'run')
    const finished = work.filter(j => j.state !== 'run')
    const failed = finished.filter(j => j.state === 'fail').length
    const hasBuilt = !building && d.buildFinishedAt > 0
    const agents = (work.length > 0 || building || hasBuilt) && (
      <Box flexDirection="column">
        {running.map((j, i) =>
          row(
            `j${i}`,
            <Text>
              <Text color="claude">↳ </Text>
              {cut(j.name, NAME_MAX) || j.kind}
              {j.model !== '' ? <Text color={MODEL_COLOR[j.model] ?? 'subtle'}> {j.model}</Text> : ''}
            </Text>,
            clock(Math.max(now, j.startedAt) - j.startedAt),
          ),
        )}
        {finished.length > 0 &&
          row(
            'jd',
            <Text>
              <Text dimColor>↳ {finished.length - failed} done</Text>
              {failed > 0 ? <Text color="error"> · {failed} failed</Text> : ''}
            </Text>,
          )}
        {building && row('bl', <Text dimColor>⚙ building</Text>, clock(Math.max(0, now - d.buildStartedAt)))}
        {hasBuilt && row('bl', <Text dimColor>⚙ built {brief(Math.max(0, now - d.buildFinishedAt))} ago</Text>)}
      </Box>
    )

    const isCalm = h8.level === 'calm'
    const heatText = [
      h8.gradle > 0 ? `gradle ${h8.gradle}` : '',
      h8.sims > 0 ? `sim ${h8.sims}` : '',
      h8.emus > 0 ? `emu ${h8.emus}` : '',
      h8.level === 'warm' && hottest ? `${hottest.name} ${hottest.cpu}%` : '',
    ]
      .filter(Boolean)
      .join(' · ')
    const loud = pulls.filter(pr => pr.ci !== 'fail' && (pr.ci === 'wait' || pr.merge === 'DIRTY'))
    const green = pulls.length - loud.length - failing.length
    const isMaestro =
      d.isViewerUp &&
      (live.some(a => a.tool.startsWith('mcp__maestro__')) ||
        work.some(j => j.state === 'run' && /maestro/i.test(j.name)))
    const system = (h8.loads.length > 0 || pulls.length > 0 || d.repo !== '' || isMaestro) && (
      <Box flexDirection="column">
        {d.repo !== '' &&
          row(
            'sr',
            <Text dimColor>
              ⎇ {cut(d.branch || d.repo, NAME_MAX)}
              {d.dirty > 0 ? ` ±${d.dirty}` : ''}
              {d.ahead > 0 ? ` ↑${d.ahead}` : ''}
              {d.behind > 0 ? ` ↓${d.behind}` : ''}
            </Text>,
          )}
        {loud.length + green > 0 &&
          row(
            'sp',
            <Text>
              <Text dimColor>PR</Text>
              {loud.map(pr => (
                <Text key={`p${pr.n}`} color={pr.merge === 'DIRTY' ? 'error' : 'warning'}>
                  {' '}
                  {pr.merge === 'DIRTY' ? '⊘' : '◌'} #{pr.n}
                </Text>
              ))}
              {green > 0 ? <Text color="success"> ✓ {green}</Text> : ''}
            </Text>,
          )}
        {h8.loads.length > 0 &&
          row(
            'sh',
            <Text>
              <Text color={HEAT_COLOR[h8.level]} dimColor={isCalm}>
                ● {h8.load.toFixed(1)} {spark(h8.loads.slice(-12))}
              </Text>
              {heatText ? <Text dimColor> {heatText}</Text> : ''}
            </Text>,
          )}
        {d.phone !== '' && row('sd', <Text dimColor>▯ {d.phone}</Text>)}
        {isMaestro && row('sm', <Link href={VIEWER} label="maestro ↗" />)}
      </Box>
    )

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        <Box flexDirection="column">
          <Box width={wide} gap={2}>
            <Box flexGrow={1} flexShrink={1}>
              <Text wrap="truncate-end">{title}</Text>
            </Box>
            <Box flexShrink={0} gap={2}>
              <Button key="stop" plain onPress={() => stopAll($)}>
                <Text dimColor>{isNarrow ? '■' : '■ Stop'}</Text>
              </Button>
              <Button key="close" plain role="dismiss" onPress={() => closePane($)}>
                <Text dimColor>{isNarrow ? '✕' : '✕ Close'}</Text>
              </Button>
            </Box>
          </Box>
          {bar}
        </Box>
        {needs}
        {n > 0 && <Box flexDirection="column">{stepper}</Box>}
        {agents}
        {system}
      </Box>
    )
  })
}

function sections(out: string): Record<string, string[]> {
  const map: Record<string, string[]> = {}
  let current: string[] = []
  for (const line of out.split('\n')) {
    if (/^@[a-z]+$/.test(line)) {
      current = []
      map[line.slice(1)] = current
    } else if (line.trim() !== '') {
      current.push(line)
    }
  }

  return map
}

function countOf(sec: Record<string, string[]>, name: string): number {
  return Number((sec[name]?.[0] ?? '0').trim()) || 0
}

function heatOf(sec: Record<string, string[]>, prev: Heat): Heat {
  const therm = (sec.therm ?? []).join(' ')
  const limit = Number(therm.match(/CPU_Speed_Limit\s*=\s*(\d+)/)?.[1] ?? 100)
  const warned = Number(therm.match(/warning level[^\d]*(\d+)/i)?.[1] ?? 0)
  const pressure = limit < 60 || warned >= 2 ? 'heavy' : limit < 100 || warned === 1 ? 'moderate' : 'nominal'
  const load = Number((sec.load?.[0] ?? '').match(/[\d.]+/)?.[0] ?? 0) || 0
  const hot = (sec.ps ?? []).flatMap(line => {
    const m = line.trim().match(/^([\d.]+)\s+(.+)$/)
    const cpu = Math.round(Number(m?.[1] ?? 0))

    return m && cpu >= 50 ? [{ name: (m[2] ?? '').split('/').pop()?.slice(0, 22) ?? '', cpu }] : []
  })
  const level: HeatLevel =
    pressure === 'heavy' || load > 8 ? 'hot' : pressure === 'moderate' || load >= 5 ? 'warm' : 'calm'

  return {
    level,
    pressure,
    load: Math.round(load * 10) / 10,
    loads: [...prev.loads, Math.round(load * 10) / 10].slice(-20),
    hot: hot.slice(0, 3),
    gradle: countOf(sec, 'gd'),
    sims: countOf(sec, 'sim'),
    emus: countOf(sec, 'emu'),
  }
}

function deskOf(sec: Record<string, string[]>, prev: Desk, now: number): Desk {
  const git = sec.git ?? []
  const head = git.find(l => l.startsWith('# branch.head '))?.slice(14) ?? ''
  const ab = git.find(l => l.startsWith('# branch.ab '))?.match(/\+(\d+) -(\d+)/)
  const next: Desk = {
    ...prev,
    repo: (sec.top?.[0] ?? '').split('/').pop() ?? '',
    branch: head,
    dirty: git.filter(l => !l.startsWith('#')).length,
    ahead: Number(ab?.[1] ?? 0),
    behind: Number(ab?.[2] ?? 0),
    phones: (sec.adb ?? []).length,
    phone: (sec.adb?.[0] ?? '').trim().replace(/_/g, ' ').slice(0, 20),
    isViewerUp: sec.port?.[0] === 'up',
  }
  const gw = (sec.gw?.[0] ?? '').trim().match(/^(\S+)\s+(.*)$/)
  if (gw) {
    const startedAt = now - etimeMs(gw[1] ?? '')
    const isSame = prev.buildFinishedAt === 0 && Math.abs(prev.buildStartedAt - startedAt) < 5000
    next.buildTasks = ((gw[2] ?? '').split('gradle-wrapper.jar')[1] ?? '')
      .split(/\s+/)
      .filter(arg => /^:?[A-Za-z][\w:]*$/.test(arg))
      .join(' ')
      .slice(0, 60)
    next.buildStartedAt = isSame ? prev.buildStartedAt : startedAt
    next.buildFinishedAt = 0
  } else if (prev.buildStartedAt > 0 && prev.buildFinishedAt === 0) {
    next.buildFinishedAt = now
  } else if (prev.buildFinishedAt > 0 && now - prev.buildFinishedAt > BUILD_KEEP) {
    next.buildTasks = ''
    next.buildStartedAt = 0
    next.buildFinishedAt = 0
  }

  return next
}

function etimeMs(etime: string): number {
  const [days, rest] = etime.includes('-') ? etime.split('-') : ['0', etime]
  const parts = (rest ?? '').split(':').map(Number)
  const sec = parts.reduce((sum, part) => sum * 60 + (part || 0), 0)

  return (Number(days) * 86_400 + sec) * 1000
}

function prsOf(json: string): Pr[] {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    return []
  }
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.slice(0, 12).flatMap(one => {
    const r = one as { n?: unknown; t?: unknown; h?: unknown; b?: unknown; m?: unknown; d?: unknown; x?: unknown; o?: unknown; c?: unknown }
    if (typeof r.n !== 'number') {
      return []
    }
    const checks = Array.isArray(r.c) ? r.c.map(String) : []
    const checked = Number(r.x) || 0

    return [
      {
        n: r.n,
        title: String(r.t ?? '').slice(0, 60),
        head: String(r.h ?? ''),
        base: String(r.b ?? ''),
        ci: ciOf(checks),
        merge: String(r.m ?? ''),
        isDraft: r.d === true,
        checked,
        total: checked + (Number(r.o) || 0),
      },
    ]
  })
}

function ciOf(checks: string[]): Pr['ci'] {
  if (checks.length === 0) {
    return 'none'
  }
  if (checks.some(c => ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(c))) {
    return 'fail'
  }
  if (checks.some(c => ['', 'PENDING', 'IN_PROGRESS', 'QUEUED', 'EXPECTED', 'WAITING', 'REQUESTED'].includes(c))) {
    return 'wait'
  }

  return 'ok'
}

function chipsOf(
  s: { ask: Ask; heat: Heat; desk: Desk; prs: Pr[]; jobs: Job[] },
  now: number,
): Chip[] {
  const chips: Chip[] = []
  const count = (ci: Pr['ci']) => s.prs.filter(pr => pr.ci === ci).length
  const running = s.jobs.filter(j => j.state === 'run' && isTask(j)).length
  const top = s.heat.hot[0]
  if (s.ask.text !== '') {
    chips.push({ rank: 0, text: '? waiting', color: 'warning' })
  }
  if (s.heat.loads.length > 0) {
    const isCalm = s.heat.level === 'calm'
    chips.push({
      rank: isCalm ? 4 : s.heat.level === 'hot' ? 0 : 1,
      text: `● ${s.heat.load.toFixed(1)}${!isCalm && top ? ` ${top.name}` : ''}`,
      color: HEAT_COLOR[s.heat.level],
      isDim: isCalm,
    })
  }
  if (count('fail') > 0) {
    chips.push({ rank: 0, text: `PR ✗${count('fail')}`, color: 'error' })
  }
  if (running > 0) {
    chips.push({ rank: 3, text: `↳ ${running}`, isDim: true })
  }
  if (s.desk.buildStartedAt > 0 && s.desk.buildFinishedAt === 0) {
    chips.push({ rank: 3, text: `⚙ ${clock(Math.max(0, now - s.desk.buildStartedAt))}`, isDim: true })
  }
  if (count('wait') > 0) {
    chips.push({ rank: 3, text: `PR ◌${count('wait')}`, color: 'warning' })
  }
  if (count('ok') > 0 && count('fail') === 0 && count('wait') === 0) {
    chips.push({ rank: 4, text: `PR ✓${count('ok')}`, color: 'success', isDim: true })
  }
  if (s.desk.phone !== '') {
    chips.push({ rank: 5, text: s.desk.phone, isDim: true })
  }

  return chips.sort((a, b) => a.rank - b.rank)
}

function liveOf(list: Activity[], now: number): Activity[] {
  return list.filter(a => a.state === 'run' && (now === 0 || now - a.startedAt < CALL_STALE))
}

function questionOf(text: string): string {
  const trimmed = text.trim().replace(/[*_`)\s]+$/, '')
  if (!trimmed.endsWith('?')) {
    return ''
  }
  const last = trimmed.split('\n').filter(line => line.trim() !== '').pop() ?? ''

  return oneLine(last.replace(/^[\s>*#-]+/, '').replace(/\*\*/g, ''), 140)
}

function firstQuestion(input: Record<string, unknown>): string {
  const list = input.questions
  const first = Array.isArray(list) ? (list[0] as { question?: unknown } | undefined) : undefined

  return oneLine(typeof first?.question === 'string' ? first.question : 'A question is open', 140)
}

function backgroundId(result: unknown): string {
  if (typeof result !== 'object' || result === null) {
    return ''
  }
  const r = result as Record<string, unknown>
  const id = r.backgroundTaskId ?? r.taskId ?? r.task_id

  return typeof id === 'string' ? id : ''
}

function isTask(j: Job): boolean {
  return j.kind === 'agent' || (j.kind === 'flow' && j.name !== '' && j.name !== 'Workflow')
}

function cleanNote(note: string | undefined): string {
  return (note ?? '')
    .split(/\s+/)
    .filter(w => !(/^[a-z0-9]{7,}$/i.test(w) && /\d/.test(w) && /[a-z]/i.test(w)))
    .join(' ')
    .trim()
}

function cut(text: string, max: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) {
    return line
  }
  const head = line.slice(0, max - 1)
  const space = head.lastIndexOf(' ')

  return `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()}…`
}

function noteOf(s: Step): string {
  return cut(cleanNote(s.note), NOTE_MAX)
}

function modelChip(model: string): string {
  const name = ['fable', 'opus', 'sonnet', 'haiku'].find(one => model.toLowerCase().includes(one))

  return name ? name.charAt(0).toUpperCase() + name.slice(1) : ''
}

function oneLine(text: string, max: number): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, max)
}

function cleanSteps(raw: unknown): Step[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const allowed: StepStatus[] = ['pending', 'running', 'done', 'blocked']

  return raw.slice(0, 30).flatMap(one => {
    const s = one as { title?: unknown; status?: unknown; note?: unknown; eta?: unknown }
    if (typeof s.title !== 'string') {
      return []
    }
    const status = allowed.includes(s.status as StepStatus) ? (s.status as StepStatus) : 'pending'
    const step: Step = { title: s.title.slice(0, 80), status }
    if (typeof s.note === 'string' && s.note !== '') {
      step.note = s.note.slice(0, 120)
    }
    const eta = typeof s.eta === 'number' && Number.isFinite(s.eta) && s.eta > 0 ? s.eta : etaIn(step.note ?? '')
    if (eta !== undefined) {
      step.eta = Math.min(600, eta)
    }

    return [step]
  })
}

function etaIn(text: string): number | undefined {
  const m = text.match(/~\s*(\d+(?:\.\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?)\b/i)
  if (!m) {
    return undefined
  }
  const value = Number(m[1])

  return value > 0 ? (/^h/i.test(m[2] ?? '') ? value * 60 : value) : undefined
}

function timeSteps(next: Step[], prev: Step[], now: number): Step[] {
  return next.map((s, i) => {
    const old = prev[i]?.title === s.title ? prev[i] : prev.find(o => o.title === s.title)
    const isRerun = s.status === 'running' && old !== undefined && old.status !== 'running' && old.status !== 'blocked'
    const startedAt = isRerun ? now : (old?.startedAt ?? (s.status === 'pending' ? undefined : now))
    const out: Step = { ...s }
    if (startedAt !== undefined) {
      out.startedAt = startedAt
    }
    const eta = s.eta ?? old?.eta
    if (eta !== undefined) {
      out.eta = eta
    }
    if (s.status === 'done') {
      out.ms = old?.ms ?? (startedAt !== undefined && old?.status !== undefined ? now - startedAt : 0)
    }

    return out
  })
}

function endOf(p: Plan): number {
  return p.steps.reduce((end, s) => Math.max(end, (s.startedAt ?? 0) + (s.ms ?? 0)), p.startedAt)
}

function stepMs(s: Step, now: number): number {
  if (s.status === 'done') {
    return s.ms ?? 0
  }
  if ((s.status === 'running' || s.status === 'blocked') && s.startedAt && now > 0) {
    return Math.max(0, now - s.startedAt)
  }

  return 0
}

function stepTime(s: Step, now: number): string {
  const ms = stepMs(s, now)

  return ms > 0 ? clock(ms).padStart(7) : ''
}


function etaLeft(s: Step, now: number): number | undefined {
  return s.eta !== undefined && s.startedAt && now > 0 ? s.eta * 60_000 - (now - s.startedAt) : undefined
}

function etaFill(p: Plan, now: number): number | undefined {
  const s = p.steps.find(one => one.status === 'running')
  const left = s ? etaLeft(s, now) : undefined

  return s?.eta !== undefined && left !== undefined ? Math.max(0, Math.min(1, 1 - left / (s.eta * 60_000))) : undefined
}


function totalEta(p: Plan, now: number): string {
  const open = p.steps.filter(s => s.status !== 'done')
  const known = open.filter(s => s.eta !== undefined)
  if (known.length === 0) {
    return ''
  }
  const ms = known.reduce(
    (sum, s) => sum + (s.status === 'pending' ? (s.eta ?? 0) * 60_000 : Math.max(0, etaLeft(s, now) ?? (s.eta ?? 0) * 60_000)),
    0,
  )

  return `${known.length < open.length ? '≥' : '~'}${brief(ms)}`
}

function brief(ms: number): string {
  const sec = Math.round(ms / 1000)
  if (sec < 60) {
    return `${sec}s`
  }
  const min = Math.round(sec / 60)

  if (min < 60) {
    return `${min}m`
  }

  return min >= 600 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`
}

function mark(status: StepStatus, pulse: boolean): string {
  if (status === 'running') {
    return pulse ? '◉' : '◎'
  }

  return status === 'done' ? '●' : status === 'blocked' ? '▲' : '○'
}

function spark(values: number[]): string {
  const top = Math.max(8, ...values)

  return values.map(v => SPARK[Math.min(7, Math.max(0, Math.round((v / top) * 7)))] ?? ' ').join('')
}

function progressLine(
  steps: Step[],
  cells: number,
  phase: number,
  isLive: boolean,
  fill: number | undefined,
): Run[] {
  const out: Run[] = []
  const push = (text: string, color: string): void => {
    const last = out[out.length - 1]
    if (last && last.color === color) {
      last.text += text
    } else {
      out.push({ text, color })
    }
  }
  const n = steps.length
  const head = (phase * 3) % (cells + 6)
  for (let i = 0; i < cells; i++) {
    const index = Math.min(n - 1, Math.floor((i * n) / cells))
    const s = steps[index]
    if (!s) {
      const isOn = i <= head && i > head - 6
      push(isOn ? '━' : '─', isOn ? 'claude' : 'inactive')
    } else if (s.status === 'running') {
      const first = Math.ceil((index * cells) / n)
      const span = Math.max(1, Math.ceil(((index + 1) * cells) / n) - first)
      const at = first + ((phase * 2) % span)
      const isOn = fill !== undefined ? i - first < Math.round(fill * span) : isLive && (i === at || i === at + 1)
      push(isOn ? '━' : '─', isOn ? 'claude' : 'inactive')
    } else {
      push(s.status === 'pending' ? '─' : '━', COLOR[s.status])
    }
  }

  return out
}

function track(steps: Step[]): { text: string; color: string }[] {
  if (steps.length > 12) {
    return Array.from({ length: 12 }, (_, i) => {
      const s = steps[Math.floor((i * steps.length) / 12)]
      const status = s?.status ?? 'pending'

      return { text: status === 'pending' ? '╌' : '━', color: COLOR[status] }
    })
  }

  return steps.flatMap((s, i) => {
    const cell = { text: mark(s.status, true), color: COLOR[s.status] }
    const link = { text: s.status === 'done' ? '━' : '╌', color: s.status === 'done' ? 'success' : 'inactive' }

    return i < steps.length - 1 ? [cell, link] : [cell]
  })
}

function clock(ms: number): string {
  const sec = Math.round(ms / 1000)
  if (sec < 60) {
    return `${sec}s`
  }
  const min = Math.floor(sec / 60)
  if (min < 60) {
    return `${min}m ${String(sec % 60).padStart(2, '0')}s`
  }

  return `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m`
}

function shortTool(tool: string): string {
  const mcp = tool.match(/^mcp__(.+?)__(.+)$/)

  return mcp ? `${mcp[1]}·${mcp[2]}` : tool
}

function describe(tool: string, input: Record<string, unknown>): string {
  const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  const short = (path: string) => path.split('/').slice(-2).join('/')
  if (tool === 'Bash') {
    return oneLine(text('description') || text('command'), 70)
  }
  if (tool === 'Read' || tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit') {
    return `${tool} ${short(text('file_path') || text('notebook_path'))}`
  }
  if (tool === 'Grep' || tool === 'Glob') {
    return `${tool} ${oneLine(text('pattern'), 70)}`
  }
  if (tool === 'Agent' || tool === 'Task') {
    return `Agent: ${oneLine(text('description'), 70)}`
  }
  if (tool === 'Skill') {
    return `Skill ${text('skill')}`
  }
  if (tool === 'WebFetch' || tool === 'WebSearch') {
    return `${tool} ${oneLine(text('url') || text('query'), 70)}`
  }
  if (tool === 'Monitor' || tool === 'Workflow') {
    return oneLine(text('description') || text('name') || tool, 70)
  }

  return shortTool(tool)
}
