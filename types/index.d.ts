export type StepStatus = 'pending' | 'running' | 'done' | 'blocked'
export type Step = { title: string; status: StepStatus; note?: string; eta?: number; startedAt?: number; ms?: number }
export type Plan = { goal: string; steps: Step[]; startedAt: number }
export type Activity = {
  id: string
  tool: string
  label: string
  isSub: boolean
  state: 'run' | 'ok' | 'fail'
  startedAt: number
  ms: number
}
export type HeatLevel = 'calm' | 'warm' | 'hot'
export type Heat = {
  level: HeatLevel
  pressure: string
  load: number
  loads: number[]
  hot: { name: string; cpu: number }[]
  gradle: number
  sims: number
  emus: number
}
export type Desk = {
  repo: string
  branch: string
  dirty: number
  ahead: number
  behind: number
  buildTasks: string
  buildStartedAt: number
  buildFinishedAt: number
  phones: number
  phone: string
  isViewerUp: boolean
}
export type Pr = {
  n: number
  title: string
  head: string
  base: string
  ci: 'ok' | 'fail' | 'wait' | 'none'
  merge: string
  isDraft: boolean
  checked: number
  total: number
}
export type Job = {
  id: string
  kind: 'agent' | 'shell' | 'monitor' | 'flow'
  name: string
  model: string
  state: 'run' | 'ok' | 'fail'
  startedAt: number
  endedAt: number
}
export type Mode = 'on' | 'closed' | 'off'
export type Ask = { text: string; at: number }

declare module 'claude-code' {
  interface PluginState {
    progress: {
      plan: Shaped<Plan>
      feed: Shaped<Activity[]>
      turnStart: Shaped<number>
      tick: number
      heat: Shaped<Heat>
      desk: Shaped<Desk>
      prs: Shaped<Pr[]>
      jobs: Shaped<Job[]>
      ask: Shaped<Ask>
      mode: Shaped<Mode | ''>
    }
  }
}
