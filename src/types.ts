export type ISODate = `${number}-${number}-${number}`

export type ReadingGoal = {
  minutesPerDay: number
  // local "clock" window (HH:MM 24h)
  windowStart: string
  windowEnd: string
}

export type ReadingLogEntry = {
  date: ISODate
  minutes: number
}

export type Book = {
  id: string
  title: string
  author?: string
  characters?: string
  source?: 'manual' | 'upload' | 'apple_books' | 'kindle'
  originalFileName?: string
  fileKey?: string
  fileMime?: string
  readerMode?: 'file' | 'chapters'
  chapters?: Array<{ id: string; title: string; order: number }>
  sample?: { title?: string; text?: string }
  buyLinks?: { amazon?: string; appleBooks?: string; barnesNoble?: string; library?: string }
  addedAt: number
  finishedAt?: number
}

export type Badge = {
  id: string
  bookId: string
  title: string
  subtitle?: string
  earnedAt: number
}

export type AppState = {
  goal: ReadingGoal
  logs: ReadingLogEntry[]
  books: Book[]
  badges: Badge[]
  points: number
  // Tropestry mini-game (kept lightweight/local)
  hearts?: number
  dailyFlame?: { current: number; lastSuccessDate?: ISODate }
  tropeMatches?: Array<{ author: string; trope: string; correct: boolean; at: number }>
}

