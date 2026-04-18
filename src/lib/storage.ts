import type { AppState } from '../types'

const STORAGE_KEY = 'romance-reader:v1'

export function defaultState(): AppState {
  return {
    goal: {
      minutesPerDay: 20,
      windowStart: '20:00',
      windowEnd: '22:00',
    },
    logs: [],
    books: [
      {
        id: crypto.randomUUID(),
        title: 'Pride and Prejudice',
        author: 'Jane Austen',
        characters: 'Elizabeth Bennet, Mr. Darcy',
        addedAt: Date.now(),
        source: 'manual',
      },
    ],
    badges: [],
    points: 0,
    hearts: 0,
    dailyFlame: { current: 0 },
    tropeMatches: [],
  }
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return defaultState()
    const parsed = JSON.parse(raw) as AppState
    return {
      ...defaultState(),
      ...parsed,
      goal: { ...defaultState().goal, ...parsed.goal },
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      books: Array.isArray(parsed.books) ? parsed.books : [],
      badges: Array.isArray(parsed.badges) ? parsed.badges : [],
      points: typeof parsed.points === 'number' ? parsed.points : 0,
      hearts: typeof (parsed as any).hearts === 'number' ? (parsed as any).hearts : 0,
      dailyFlame:
        typeof (parsed as any).dailyFlame === 'object' && (parsed as any).dailyFlame
          ? (parsed as any).dailyFlame
          : { current: 0 },
      tropeMatches: Array.isArray((parsed as any).tropeMatches) ? (parsed as any).tropeMatches : [],
    }
  } catch {
    return defaultState()
  }
}

export function saveState(state: AppState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

