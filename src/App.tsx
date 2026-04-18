import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppState, Book, ISODate, ReadingLogEntry } from './types'
import { isoAddDays, isoToday } from './lib/date'
import { loadState, saveState } from './lib/storage'
import { loadBookFile, saveBookFile } from './lib/bookFiles'
import { loadChapter, saveChapter } from './lib/bookChapters'

type Tab = 'streak' | 'library' | 'rewards' | 'authors'

type AuthorTropeDB = {
  version: number
  defaults: { tropes: string[]; sampleText: string; answer: string; links?: { amazon?: string; apple?: string; bn?: string } }
  authors: Array<{
    name: string
    tropes?: string[]
    sampleText?: string
    answer?: string
    links?: { amazon?: string; apple?: string; bn?: string }
    books?: Array<{
      title: string
      tropes?: string[]
      sampleText?: string
      answer?: string
      links?: { amazon?: string; apple?: string; bn?: string }
    }>
  }>
}

import authorTropeDb from './data/authorTropes.json'
import topRomanceAuthors from './data/topRomanceAuthors.json'

type TopRomanceDB = {
  authors: Array<{ name: string; books: string[] }>
}

function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ')
}

function minutesToday(logs: ReadingLogEntry[], today: ISODate): number {
  return logs.filter((l) => l.date === today).reduce((sum, l) => sum + l.minutes, 0)
}

function upsertTodayLog(
  logs: ReadingLogEntry[],
  today: ISODate,
  minutesToAdd: number,
): ReadingLogEntry[] {
  const next = logs.slice()
  const idx = next.findIndex((l) => l.date === today)
  if (idx >= 0) {
    next[idx] = { ...next[idx], minutes: Math.max(0, next[idx].minutes + minutesToAdd) }
    return next
  }
  next.push({ date: today, minutes: Math.max(0, minutesToAdd) })
  return next
}

function computeStreak(logs: ReadingLogEntry[], goalMinutes: number, today: ISODate) {
  // streak counts consecutive days (including today) where minutes >= goalMinutes
  const byDate = new Map<ISODate, number>()
  for (const l of logs) byDate.set(l.date, (byDate.get(l.date) ?? 0) + l.minutes)

  let streak = 0
  for (let i = 0; ; i++) {
    const d = isoAddDays(today, -i)
    const m = byDate.get(d) ?? 0
    if (m >= goalMinutes) streak++
    else break
  }
  return streak
}

function App() {
  const [tab, setTab] = useState<Tab>('streak')
  const [state, setState] = useState<AppState>(() => loadState())

  useEffect(() => {
    const syncFromHash = () => {
      const fromHash = window.location.hash.replace('#', '')
      if (fromHash === 'streak' || fromHash === 'library' || fromHash === 'rewards' || fromHash === 'authors') {
        setTab(fromHash)
      }
    }
    syncFromHash()
    window.addEventListener('hashchange', syncFromHash)
    return () => window.removeEventListener('hashchange', syncFromHash)
  }, [])

  useEffect(() => {
    saveState(state)
  }, [state])

  const today = useMemo(() => isoToday(), [])
  const todayMinutes = useMemo(
    () => minutesToday(state.logs, today),
    [state.logs, today],
  )
  const streak = useMemo(
    () => computeStreak(state.logs, state.goal.minutesPerDay, today),
    [state.goal.minutesPerDay, state.logs, today],
  )

  const [manualMinutes, setManualMinutes] = useState<number>(15)

  const completedBooks = useMemo(
    () => state.books.filter((b) => Boolean(b.finishedAt)),
    [state.books],
  )

  const pointsFromBooks = completedBooks.length * 20
  const pointsTotal = state.points + pointsFromBooks
  const hearts = state.hearts ?? 0
  const dailyFlame = state.dailyFlame?.current ?? 0

  function awardTropeMatch(input: { author: string; trope: string; correct: boolean }) {
    if (!input.correct) {
      setState((s) => ({
        ...s,
        tropeMatches: [{ author: input.author, trope: input.trope, correct: false, at: Date.now() }, ...(s.tropeMatches ?? [])],
      }))
      return
    }

    setState((s) => {
      const todayIso = isoToday()
      const prevFlame = s.dailyFlame?.current ?? 0
      const last = s.dailyFlame?.lastSuccessDate
      const nextFlame =
        last === todayIso ? s.dailyFlame ?? { current: prevFlame } : { current: prevFlame + 1, lastSuccessDate: todayIso }

      const nextHearts = (s.hearts ?? 0) + 10
      const nextMatches = [
        { author: input.author, trope: input.trope, correct: true, at: Date.now() },
        ...(s.tropeMatches ?? []),
      ]

      return { ...s, hearts: nextHearts, dailyFlame: nextFlame, tropeMatches: nextMatches }
    })
  }

  function pointsForAddBook(source: Book['source']): number {
    switch (source) {
      case 'apple_books':
        return 20
      case 'kindle':
        return 20
      case 'upload':
        return 15
      case 'manual':
      default:
        return 10
    }
  }

  function addBook(input: Omit<Book, 'id' | 'addedAt' | 'finishedAt'>) {
    const book: Book = { id: crypto.randomUUID(), addedAt: Date.now(), ...input }
    const source = book.source ?? 'manual'
    setState((s) => ({
      ...s,
      books: [book, ...s.books],
      points: s.points + pointsForAddBook(source),
    }))
  }

  function finishBook(bookId: string) {
    setState((s) => {
      const book = s.books.find((b) => b.id === bookId)
      if (!book || book.finishedAt) return s

      const finishedAt = Date.now()
      const updatedBooks = s.books.map((b) =>
        b.id === bookId ? { ...b, finishedAt } : b,
      )

      const badgeTitle = book.title
      const badgeSubtitle =
        book.characters?.trim() || book.author?.trim() || 'Completed book'

      const badgeId = crypto.randomUUID()
      const updatedBadges = [
        {
          id: badgeId,
          bookId,
          title: badgeTitle,
          subtitle: badgeSubtitle,
          earnedAt: finishedAt,
        },
        ...s.badges,
      ]

      return { ...s, books: updatedBooks, badges: updatedBadges, points: s.points + 25 }
    })
  }

  function logReading(minutes: number) {
    setState((s) => ({
      ...s,
      logs: upsertTodayLog(s.logs, today, minutes),
    }))
  }

  function goToTab(next: Tab) {
    setTab(next)
    window.history.replaceState(null, '', `#${next}`)
  }

  return (
    <div className="legacy-light min-h-full bg-slate-950">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-slate-950/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 shadow-lg shadow-cyan-500/20" />
            <span className="text-sm font-semibold tracking-wide text-white">
              Romance Reader
            </span>
          </div>

          <nav className="flex items-center gap-1 rounded-2xl border border-white/10 bg-white/5 p-1 text-sm">
            {(
              [
                ['streak', 'Streak'],
                ['library', 'Library'],
                ['rewards', 'Rewards'],
                ['authors', 'Authors'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                  onClick={() => goToTab(id)}
                className={classNames(
                    'rounded-xl px-4 py-2.5 font-semibold transition',
                  tab === id
                    ? 'bg-gray-200 text-black border border-black/20'
                    : 'text-black/75 hover:bg-black/5 hover:text-black',
                )}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200">
              <span className="font-semibold text-white">{pointsTotal}</span> pts
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200">
              <span className="font-semibold text-white">{hearts}</span> hearts
              <span className="mx-2 text-white/20">•</span>
              <span className="font-semibold text-white">{dailyFlame}</span> flame
            </div>
          </div>
        </div>
      </header>

      <div className="sticky top-[74px] z-10 border-b border-black/10 bg-white/90 backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-6xl grid-cols-4 gap-2 px-4 py-2">
          {(
            [
              ['streak', 'Streak'],
              ['library', 'Library'],
              ['rewards', 'Rewards'],
              ['authors', 'Authors'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => goToTab(id)}
              className={classNames(
                'rounded-xl border px-2 py-2 text-xs font-semibold transition',
                tab === id
                  ? 'border-black/20 bg-gray-200 text-black'
                  : 'border-black/20 bg-white text-black hover:bg-black/5',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <main>
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0">
            <div className="absolute -left-48 -top-48 h-96 w-96 rounded-full bg-pink-500/20 blur-3xl" />
            <div className="absolute -right-48 -top-24 h-96 w-96 rounded-full bg-indigo-500/25 blur-3xl" />
          </div>

          <div className="mx-auto max-w-6xl px-4 py-10 md:py-14">
            <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-300" />
                  Read romance. Keep your streak. Earn badges.
                </p>
                <h1 className="mt-5 text-3xl font-semibold tracking-tight text-white md:text-4xl">
                  Your cozy romance reading tracker
                </h1>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
                  Set a daily reading time, log your minutes, and collect a badge
                  every time you finish a book.
                </p>
              </div>
              <div className="flex gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                  <p className="text-xs text-slate-300">Current streak</p>
                  <p className="mt-1 text-lg font-semibold text-white">
                    {streak} day{streak === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 md:hidden">
                  <p className="text-xs text-slate-300">Points</p>
                  <p className="mt-1 text-lg font-semibold text-white">
                    {pointsTotal}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <div className="rounded-3xl border border-white/10 bg-white/5 p-6 md:col-span-2">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Today’s goal
                    </p>
                    <p className="mt-1 text-sm text-slate-300">
                      Read{' '}
                      <span className="font-semibold text-white">
                        {state.goal.minutesPerDay} min
                      </span>{' '}
                      between{' '}
                      <span className="font-semibold text-white">
                        {state.goal.windowStart}
                      </span>{' '}
                      and{' '}
                      <span className="font-semibold text-white">
                        {state.goal.windowEnd}
                      </span>
                      .
                    </p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 px-4 py-2">
                    <p className="text-xs text-slate-300">Today</p>
                    <p className="mt-1 text-sm font-semibold text-white">
                      {todayMinutes}/{state.goal.minutesPerDay} min
                    </p>
                  </div>
                </div>

                <div className="mt-6 grid gap-4 md:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <p className="text-xs font-semibold text-slate-200">
                      Reading goal
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                      <input
                        className="w-full"
                        type="range"
                        min={5}
                        max={120}
                        step={5}
                        value={state.goal.minutesPerDay}
                        onChange={(e) =>
                          setState((s) => ({
                            ...s,
                            goal: {
                              ...s.goal,
                              minutesPerDay: Number(e.target.value),
                            },
                          }))
                        }
                      />
                      <span className="w-14 text-right text-sm font-semibold text-white">
                        {state.goal.minutesPerDay}m
                      </span>
                    </div>
                    <p className="mt-2 text-xs text-slate-400">
                      Your streak counts when you hit this number.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <p className="text-xs font-semibold text-slate-200">
                      Daily time frame
                    </p>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <label className="grid gap-1 text-xs text-slate-300">
                        Start
                        <input
                          className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                          type="time"
                          value={state.goal.windowStart}
                          onChange={(e) =>
                            setState((s) => ({
                              ...s,
                              goal: { ...s.goal, windowStart: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <label className="grid gap-1 text-xs text-slate-300">
                        End
                        <input
                          className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                          type="time"
                          value={state.goal.windowEnd}
                          onChange={(e) =>
                            setState((s) => ({
                              ...s,
                              goal: { ...s.goal, windowEnd: e.target.value },
                            }))
                          }
                        />
                      </label>
                    </div>
                    <p className="mt-2 text-xs text-slate-400">
                      This is your planned “romance reading time.”
                    </p>
                  </div>
                </div>

                <div className="mt-6 rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                  <p className="text-xs font-semibold text-slate-200">
                    Log reading for today
                  </p>
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                    <label className="flex flex-1 items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-200">
                      Minutes
                      <input
                        className="w-24 rounded-lg border border-white/10 bg-slate-950/60 px-2 py-1 text-sm text-white"
                        type="number"
                        min={1}
                        max={600}
                        value={manualMinutes}
                        onChange={(e) => setManualMinutes(Number(e.target.value))}
                      />
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
                        onClick={() => logReading(manualMinutes)}
                      >
                        Add minutes
                      </button>
                      <button
                        type="button"
                        className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
                        onClick={() => logReading(-manualMinutes)}
                      >
                        Undo
                      </button>
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">
                    (Timer can be added next—this is the productive MVP.)
                  </p>
                </div>
              </div>

              <div className="rounded-3xl border border-white/10 bg-white/5 p-6">
                <p className="text-sm font-semibold text-white">Quick stats</p>
                <dl className="mt-4 grid gap-4">
                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <dt className="text-xs text-slate-300">Books finished</dt>
                    <dd className="mt-1 text-lg font-semibold text-white">
                      {completedBooks.length}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <dt className="text-xs text-slate-300">Badges</dt>
                    <dd className="mt-1 text-lg font-semibold text-white">
                      {state.badges.length}
                    </dd>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <dt className="text-xs text-slate-300">Points</dt>
                    <dd className="mt-1 text-lg font-semibold text-white">
                      {pointsTotal}
                    </dd>
                    <p className="mt-1 text-xs text-slate-400">
                      +20/book, +25 when you mark a book finished
                    </p>
                  </div>
                </dl>
              </div>
            </div>

            <div className="mt-8">
              {tab === 'streak' ? null : null}

              {tab === 'library' ? (
                <LibraryPanel
                  books={state.books}
                  onAdd={addBook}
                  onFinish={finishBook}
                />
              ) : null}

              {tab === 'rewards' ? (
                <RewardsPanel badges={state.badges} pointsTotal={pointsTotal} />
              ) : null}

              {tab === 'authors' ? (
                <AuthorTropesPanel
                  db={authorTropeDb as AuthorTropeDB}
                  onTropeMatch={awardTropeMatch}
                />
              ) : null}

              {tab === 'streak' ? (
                <StreakPanel
                  logs={state.logs}
                  goalMinutes={state.goal.minutesPerDay}
                  today={today}
                />
              ) : null}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-3 px-4 text-sm text-slate-300 md:flex-row md:items-center">
          <p className="text-slate-400">
            Built for romance readers.
          </p>
          <p className="text-slate-500">
            © {new Date().getFullYear()} Romance Reader
          </p>
        </div>
      </footer>
    </div>
  )
}

export default App

function AuthorTropesPanel(props: { db: AuthorTropeDB; onTropeMatch: (m: { author: string; trope: string; correct: boolean }) => void }) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<AuthorTropeDB['authors'][number] | null>(null)
  const [selectedBookIdx, setSelectedBookIdx] = useState(0)
  const [visibleCount, setVisibleCount] = useState(60)
  const [readerOpen, setReaderOpen] = useState(false)
  const [gameOpen, setGameOpen] = useState(false)
  const [unlocked, setUnlocked] = useState(false)
  const [choice, setChoice] = useState<string | null>(null)
  const [result, setResult] = useState<'idle' | 'correct' | 'wrong'>('idle')
  const [options, setOptions] = useState<string[]>([])

  function normalizeAuthor(name: string) {
    return name
      .replace(/\[[^\]]+\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  }

  function generatedSampleChapter(author: string, title: string, tropeHint: string) {
    return `Chapter One\n\n${author} never planned to walk into this kind of trouble, not on a Tuesday and not in shoes that were already ruining their feet.\n\nThe rain came down in silver lines as the city blurred around them, and ${title} became less of a title and more of a warning.\n\n\"You look like you need a rescue,\" came the voice from the doorway.\n\n\"I don't do rescues,\" they replied, lying.\n\nInside, the lights were low, the coffee was too strong, and the chemistry was immediate enough to be suspicious.\n\n\"Tell me your name,\" the stranger said.\n\n\"Only if you tell me why you keep looking at me like that.\"\n\nThe smile that followed was all promise and bad decisions.\n\n\"Because this feels like ${tropeHint.toLowerCase()},\" the stranger said. \"And those never end quietly.\"\n\nBy the time the storm broke, one thing was certain: this story had already started, and neither of them would leave unchanged.`
  }

  const mergedAuthors = useMemo(() => {
    const top = (topRomanceAuthors as TopRomanceDB).authors
    const map = new Map<string, AuthorTropeDB['authors'][number]>()

    for (const a of props.db.authors) {
      map.set(normalizeAuthor(a.name), { ...a })
    }

    for (const t of top) {
      const key = normalizeAuthor(t.name)
      const existing = map.get(key)
      const topBooks = t.books.map((title) => ({ title }))
      if (!existing) {
        map.set(key, { name: t.name, books: topBooks })
        continue
      }
      const existingBooks = existing.books ?? []
      const seen = new Set(existingBooks.map((b) => b.title.toLowerCase()))
      for (const b of topBooks) {
        if (!seen.has(b.title.toLowerCase())) existingBooks.push(b)
      }
      existing.books = existingBooks
      map.set(key, existing)
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [props.db.authors])

  const normalizedQuery = query.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!normalizedQuery) return mergedAuthors
    return mergedAuthors.filter((a) => a.name.toLowerCase().includes(normalizedQuery))
  }, [normalizedQuery, mergedAuthors])

  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  useEffect(() => {
    setVisibleCount(60)
  }, [normalizedQuery])

  useEffect(() => {
    setSelectedBookIdx(0)
  }, [selected?.name])

  function onScroll(e: React.UIEvent<HTMLDivElement>) {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 120) {
      setVisibleCount((c) => Math.min(filtered.length, c + 60))
    }
  }

  const resolved = selected
    ? {
        name: selected.name,
        books:
          selected.books && selected.books.length > 0
            ? selected.books
            : [
                {
                  title: `${selected.name} — Sample`,
                  tropes: selected.tropes ?? props.db.defaults.tropes,
                  sampleText:
                    selected.sampleText ??
                    generatedSampleChapter(
                      selected.name,
                      `${selected.name} — Sample`,
                      (selected.tropes ?? props.db.defaults.tropes)[0] ?? props.db.defaults.answer,
                    ),
                  answer: selected.answer ?? props.db.defaults.answer,
                  links: selected.links ?? props.db.defaults.links ?? {},
                },
              ],
      }
    : null

  const activeBook = resolved ? resolved.books[Math.min(selectedBookIdx, resolved.books.length - 1)] : null

  function withFallbackLinks(args: { author: string; title?: string; links?: { amazon?: string; apple?: string; bn?: string } }) {
    const q = encodeURIComponent(`${args.author} ${args.title ?? ''}`.trim())
    return {
      amazon: args.links?.amazon || `https://www.amazon.com/s?k=${q}&i=stripbooks`,
      apple: args.links?.apple || `https://books.apple.com/us/search?term=${q}`,
      bn: args.links?.bn || `https://www.barnesandnoble.com/s/${q}`,
    }
  }

  function buildOptions(correct: string, pool: string[]) {
    const unique = Array.from(new Set([correct, ...pool]))
    const shuffled = unique.sort(() => Math.random() - 0.5)
    const picked = shuffled.slice(0, 6)
    if (!picked.includes(correct)) picked[0] = correct
    return picked.sort(() => Math.random() - 0.5)
  }

  function startReader() {
    if (!resolved || !activeBook) return
    setReaderOpen(true)
    setGameOpen(false)
    setUnlocked(false)
    setChoice(null)
    setResult('idle')
  }

  function startGame() {
    if (!resolved || !activeBook) return
    const pool = mergedAuthors.flatMap((a) => a.tropes ?? []).concat(props.db.defaults.tropes)
    const answer = activeBook.answer ?? props.db.defaults.answer
    const opts = buildOptions(answer, pool)
    setOptions(opts)
    setGameOpen(true)
    setReaderOpen(false)
    setUnlocked(false)
    setChoice(null)
    setResult('idle')
  }

  function closeOverlays() {
    setReaderOpen(false)
    setGameOpen(false)
  }

  function tryAnotherExcerpt() {
    const pool = filtered.filter((a) => a.name !== selected?.name)
    if (pool.length === 0) return
    const next = pool[Math.floor(Math.random() * pool.length)]
    setSelected(next)
    setSelectedBookIdx(0)
    setReaderOpen(true)
    setGameOpen(false)
    setUnlocked(false)
    setChoice(null)
    setResult('idle')
  }

  function approve(choiceValue: string) {
    if (!resolved || !activeBook) return
    setChoice(choiceValue)
    const expected = activeBook.answer ?? props.db.defaults.answer
    const correct = choiceValue === expected
    setResult(correct ? 'correct' : 'wrong')
    if (correct) setUnlocked(true)
    props.onTropeMatch({ author: resolved.name, trope: expected, correct })
  }

  function downloadTrending() {
    // uses localStorage state to avoid threading state down
    try {
      const raw = localStorage.getItem('romance-reader:v1')
      const parsed = raw ? (JSON.parse(raw) as any) : {}
      const matches = Array.isArray(parsed.tropeMatches) ? parsed.tropeMatches : []
      const counts: Record<string, number> = {}
      for (const m of matches) {
        if (!m?.correct) continue
        counts[m.trope] = (counts[m.trope] ?? 0) + 1
      }
      const report = { generatedAt: new Date().toISOString(), totals: counts }
      const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'trope-trending-report.json'
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      // ignore
    }
  }

  return (
    <PanelShell
      title="Authors → Tropes"
      subtitle="Search an author, then view their sample text + the correct game answer."
    >
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-black/20 bg-white p-4">
          <label className="grid gap-2 text-xs font-semibold text-black">
            Search
            <input
              className="rounded-xl border border-black/20 bg-white px-3 py-2 text-sm text-black"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type Abbott, Austen, Balogh…"
            />
          </label>
          <p className="mt-2 text-xs text-black/60">
            Showing <span className="font-semibold text-black">{visible.length}</span> of{' '}
            <span className="font-semibold text-black">{filtered.length}</span>
          </p>

          <div
            className="mt-3 max-h-[55vh] overflow-auto rounded-2xl border border-black/20 bg-white"
            onScroll={onScroll}
          >
            {visible.map((a) => {
              const active = selected?.name === a.name
              return (
                <button
                  key={a.name}
                  type="button"
                  onClick={() => setSelected(a)}
                  className={classNames(
                    'w-full border-b border-black/10 px-4 py-3 text-left text-sm transition last:border-b-0',
                    active ? 'bg-gray-200 text-black' : 'text-black hover:bg-black/5',
                  )}
                >
                  {a.name}
                </button>
              )
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-black/20 bg-white p-4">
          {resolved ? (
            <>
              <p className="text-sm font-semibold text-black">{resolved.name}</p>
              {resolved.books.length > 1 ? (
                <label className="mt-3 grid gap-1 text-xs font-semibold text-black/70">
                  Book
                  <select
                    className="rounded-xl border border-black/20 bg-white px-3 py-2 text-sm text-black"
                    value={selectedBookIdx}
                    onChange={(e) => setSelectedBookIdx(Number(e.target.value))}
                  >
                    {resolved.books.map((b, idx) => (
                      <option key={`${b.title}-${idx}`} value={idx}>
                        {b.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {(activeBook?.tropes ?? props.db.defaults.tropes).map((t) => (
                  <span
                    key={t}
                    className="rounded-full border border-black/20 bg-black/5 px-2 py-1 text-xs font-semibold text-black"
                  >
                    {t}
                  </span>
                ))}
              </div>

              <div className="mt-4 rounded-2xl border border-black/20 bg-black/[0.02] p-4">
                <p className="text-xs font-semibold text-black">Sample Text</p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                  {activeBook?.sampleText ??
                    generatedSampleChapter(
                      resolved.name,
                      activeBook?.title ?? 'Sample',
                      (activeBook?.tropes ?? props.db.defaults.tropes)[0] ?? props.db.defaults.answer,
                    )}
                </p>
              </div>

              <div className="mt-4 rounded-2xl border border-black/20 bg-black/[0.02] p-4">
                <p className="text-xs font-semibold text-black">Game Answer</p>
                <p className="mt-2 text-sm text-black/65">
                  Hidden until you complete the Trope Matcher.
                </p>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-xl border border-black/20 bg-gray-200 px-4 py-2 text-sm font-semibold text-black hover:bg-gray-300"
                  onClick={startReader}
                >
                  Read sample (text-only)
                </button>
                <button
                  type="button"
                  className="rounded-xl border border-black/20 bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-black/5"
                  onClick={downloadTrending}
                >
                  Download Trope Trending Report (JSON)
                </button>
              </div>
            </>
          ) : (
            <p className="text-sm text-black/60">Select an author to load sample text + the game answer.</p>
          )}
        </div>
      </div>

      {(readerOpen || gameOpen) && resolved ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button type="button" className="absolute inset-0 bg-black/35" onClick={closeOverlays} aria-label="Close" />

          <div className="relative z-10 w-full max-w-3xl overflow-hidden rounded-3xl border border-black/20 bg-white shadow-2xl shadow-black/20 backdrop-blur">
            <div className="flex items-center justify-between gap-3 border-b border-black/10 bg-black/[0.03] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-black">{resolved.name}</p>
                <p className="mt-0.5 text-xs text-black/60">
                  {readerOpen ? 'Sample Reader' : 'Trope Matcher'} • high-contrast • text-only
                </p>
              </div>
              <button
                type="button"
                className="rounded-xl border border-black/20 bg-white px-3 py-2 text-sm font-semibold text-black hover:bg-black/5"
                onClick={closeOverlays}
              >
                Close
              </button>
            </div>

            {readerOpen ? (
              <div className="max-h-[70vh] overflow-auto px-6 py-6 text-black">
                <p className="whitespace-pre-wrap text-base leading-relaxed text-gray-700">
                  {activeBook?.sampleText ??
                    generatedSampleChapter(
                      resolved.name,
                      activeBook?.title ?? 'Sample',
                      (activeBook?.tropes ?? props.db.defaults.tropes)[0] ?? props.db.defaults.answer,
                    )}
                </p>
                <div className="mt-8 rounded-2xl border border-black/20 bg-black/[0.02] p-4">
                  <p className="text-sm font-semibold text-black">End of excerpt</p>
                  <p className="mt-1 text-sm text-black/70">
                    Ready to match the trope and unlock purchase links?
                  </p>
                  <p className="mt-1 text-xs text-black/60">Progress: 1 question left</p>
                  <div className="mt-3">
                    <button
                      type="button"
                      className="w-full rounded-xl border border-black/20 bg-gray-200 px-4 py-2 text-sm font-semibold text-black hover:bg-gray-300"
                      onClick={startGame}
                    >
                      Start Trope Matcher
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="px-6 py-6 text-black">
                <p className="text-sm font-semibold">Which trope best matches this author’s excerpt?</p>
                <p className="mt-1 text-xs text-black/60">Progress: final question (1 of 1)</p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {options.map((opt) => {
                    const isChosen = choice === opt
                    const isCorrect = opt === (activeBook?.answer ?? props.db.defaults.answer)
                    const border =
                      result === 'idle'
                        ? 'border-black/20'
                        : isCorrect
                          ? 'border-emerald-600'
                          : isChosen
                            ? 'border-rose-600'
                            : 'border-black/10'
                    const bg =
                      result === 'idle'
                        ? 'bg-black/[0.02]'
                        : isCorrect
                          ? 'bg-emerald-500/10'
                          : isChosen
                            ? 'bg-rose-500/10'
                            : 'bg-black/[0.02]'
                    return (
                      <button
                        key={opt}
                        type="button"
                        className={classNames(
                          'rounded-2xl border p-4 text-left text-sm font-semibold transition hover:bg-black/5',
                          border,
                          bg,
                        )}
                        onClick={() => approve(opt)}
                        disabled={result !== 'idle'}
                      >
                        {opt}
                      </button>
                    )
                  })}
                </div>

                <div className="mt-6 rounded-2xl border border-black/20 bg-black/[0.02] p-4">
                  {result === 'correct' ? (
                    <p className="text-sm font-semibold text-emerald-700">
                      Correct. Daily Flame + Hearts earned. Purchase links unlocked.
                    </p>
                  ) : result === 'wrong' ? (
                    <p className="text-sm font-semibold text-rose-700">
                      Not quite—try another excerpt next time.
                    </p>
                  ) : (
                    <p className="text-sm text-black/70">
                      Pick carefully—answers highlight with high-contrast borders.
                    </p>
                  )}

                  {result === 'wrong' ? (
                    <div className="mt-3">
                      <button
                        type="button"
                        className="rounded-xl border border-black/20 bg-gray-200 px-4 py-2 text-sm font-semibold text-black hover:bg-gray-300"
                        onClick={tryAnotherExcerpt}
                      >
                        Try another excerpt
                      </button>
                    </div>
                  ) : null}

                  {result === 'correct' ? (
                    <p className="mt-3 text-sm font-semibold text-black">
                      Answer: {activeBook?.answer ?? props.db.defaults.answer}
                    </p>
                  ) : null}

                  <div className="mt-4 grid gap-2 sm:grid-cols-3">
                    {(() => {
                      const links = withFallbackLinks({
                        author: resolved.name,
                        title: activeBook?.title,
                        links: activeBook?.links ?? props.db.defaults.links,
                      })
                      return (
                        <>
                    <a
                      className={classNames(
                        'rounded-xl border px-3 py-2 text-center text-sm font-semibold',
                        unlocked
                          ? 'border-black/20 bg-gray-200 text-black hover:bg-gray-300'
                          : 'cursor-not-allowed border-black/10 bg-black/[0.02] text-black/40',
                      )}
                      href={unlocked ? links.amazon : undefined}
                      target="_blank"
                      rel="noreferrer"
                      aria-disabled={!unlocked}
                      onClick={(e) => {
                        if (!unlocked) e.preventDefault()
                      }}
                    >
                      Amazon
                    </a>
                    <a
                      className={classNames(
                        'rounded-xl border px-3 py-2 text-center text-sm font-semibold',
                        unlocked
                          ? 'border-black/20 bg-gray-200 text-black hover:bg-gray-300'
                          : 'cursor-not-allowed border-black/10 bg-black/[0.02] text-black/40',
                      )}
                      href={unlocked ? links.apple : undefined}
                      target="_blank"
                      rel="noreferrer"
                      aria-disabled={!unlocked}
                      onClick={(e) => {
                        if (!unlocked) e.preventDefault()
                      }}
                    >
                      Apple Books
                    </a>
                    <a
                      className={classNames(
                        'rounded-xl border px-3 py-2 text-center text-sm font-semibold',
                        unlocked
                          ? 'border-black/20 bg-gray-200 text-black hover:bg-gray-300'
                          : 'cursor-not-allowed border-black/10 bg-black/[0.02] text-black/40',
                      )}
                      href={unlocked ? links.bn : undefined}
                      target="_blank"
                      rel="noreferrer"
                      aria-disabled={!unlocked}
                      onClick={(e) => {
                        if (!unlocked) e.preventDefault()
                      }}
                    >
                      B&amp;N (eco-friendly)
                    </a>
                        </>
                      )
                    })()}
                  </div>
                  <p className="mt-3 text-xs text-black/60">
                    FTC disclosure: retailer links may be affiliate links.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </PanelShell>
  )
}

function PanelShell(props: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-black/15 bg-white p-6 shadow-sm">
      <div className="flex flex-col justify-between gap-2 md:flex-row md:items-end">
        <div>
          <h2 className="text-lg font-semibold text-black">{props.title}</h2>
          {props.subtitle ? (
            <p className="mt-1 text-sm text-black/65">{props.subtitle}</p>
          ) : null}
        </div>
      </div>
      <div className="mt-6">{props.children}</div>
    </div>
  )
}

function StreakPanel(props: {
  logs: ReadingLogEntry[]
  goalMinutes: number
  today: ISODate
}) {
  const last7 = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => isoAddDays(props.today, -(6 - i)))
    const map = new Map<ISODate, number>()
    for (const l of props.logs) map.set(l.date, (map.get(l.date) ?? 0) + l.minutes)
    return days.map((d) => ({ date: d, minutes: map.get(d) ?? 0 }))
  }, [props.logs, props.today])

  return (
    <PanelShell
      title="Streak"
      subtitle="Your last 7 days. A day counts when you hit your goal."
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {last7.map((d) => {
          const hit = d.minutes >= props.goalMinutes
          return (
            <div
              key={d.date}
              className={classNames(
                'rounded-2xl border p-4',
                hit
                  ? 'border-emerald-400/30 bg-emerald-400/10'
                  : 'border-white/10 bg-slate-950/40',
              )}
            >
              <p className="text-xs text-slate-300">{d.date}</p>
              <p className="mt-1 text-sm font-semibold text-white">
                {d.minutes} min
              </p>
              <p className={classNames('mt-1 text-xs', hit ? 'text-emerald-200' : 'text-slate-400')}>
                {hit ? 'Goal hit' : `Need ${Math.max(0, props.goalMinutes - d.minutes)} more`}
              </p>
            </div>
          )
        })}
      </div>
    </PanelShell>
  )
}

function LibraryPanel(props: {
  books: Book[]
  onAdd: (b: {
    title: string
    author?: string
    characters?: string
    source?: Book['source']
    originalFileName?: string
    fileKey?: string
    fileMime?: string
    readerMode?: Book['readerMode']
    chapters?: NonNullable<Book['chapters']>
    sample?: Book['sample']
    buyLinks?: Book['buyLinks']
  }) => void
  onFinish: (id: string) => void
}) {
  type AddMode = 'manual' | 'apple_books' | 'kindle'
  const [addMode, setAddMode] = useState<AddMode>('manual')

  const STORE_LINKS = {
    amazonBooks: 'https://www.amazon.com/amz-books/store?ccs_id=af19316c-d8c6-41d9-9ddf-7bb52d2d437f',
    barnesNoble: 'https://www.barnesandnoble.com',
  } as const

  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [characters, setCharacters] = useState('')
  const [amazonUrl, setAmazonUrl] = useState('')
  const [appleBooksUrl, setAppleBooksUrl] = useState('')
  const [barnesNobleUrl, setBarnesNobleUrl] = useState('')
  const [libraryUrl, setLibraryUrl] = useState('')
  const [sampleText, setSampleText] = useState('')

  const appleBooksInputRef = useRef<HTMLInputElement | null>(null)

  const [readerOpen, setReaderOpen] = useState(false)
  const [readerTitle, setReaderTitle] = useState<string>('')
  const [readerUrl, setReaderUrl] = useState<string | null>(null)
  const [readerMime, setReaderMime] = useState<string | null>(null)
  const [readerBookId, setReaderBookId] = useState<string | null>(null)
  const [readerChapterId, setReaderChapterId] = useState<string | null>(null)
  const [readerChapterHtml, setReaderChapterHtml] = useState<string | null>(null)
  const [readerChapters, setReaderChapters] = useState<NonNullable<Book['chapters']>>([])
  const [readerBuyLinks, setReaderBuyLinks] = useState<Book['buyLinks'] | null>(null)
  const [readerIsSample, setReaderIsSample] = useState(false)

  function LinkButton(props: { href: string; label: string; variant?: 'solid' | 'ghost' }) {
    const variant = props.variant ?? 'ghost'
    return (
      <a
        className={
          variant === 'solid'
            ? 'rounded-xl bg-white px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100'
            : 'rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10'
        }
        href={props.href}
        target="_blank"
        rel="noreferrer"
      >
        {props.label}
      </a>
    )
  }
  const epubContainerRef = useRef<HTMLDivElement | null>(null)
  const epubRenditionRef = useRef<{ destroy: () => void } | null>(null)

  function titleFromFileName(fileName: string) {
    const base = fileName.replace(/\.[^/.]+$/, '')
    return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  }

  useEffect(() => {
    if (!readerOpen) return
    if (!readerUrl || !readerMime) return
    if (!readerMime.includes('epub')) return
    if (!epubContainerRef.current) return

    epubContainerRef.current.innerHTML = ''
    let cancelled = false

    void (async () => {
      const { default: ePub } = await import('epubjs')
      if (cancelled) return
      const book = ePub(readerUrl)
      const rendition = book.renderTo(epubContainerRef.current!, {
        width: '100%',
        height: '100%',
        spread: 'none',
      })
      epubRenditionRef.current = rendition
      await rendition.display()
    })()

    return () => {
      cancelled = true
      try {
        epubRenditionRef.current?.destroy()
      } catch {
        // ignore
      } finally {
        epubRenditionRef.current = null
      }
    }
  }, [readerMime, readerOpen, readerUrl])

  useEffect(() => {
    if (!readerOpen) return
    if (!readerBookId || !readerChapterId) return
    void (async () => {
      const ch = await loadChapter(readerBookId, readerChapterId)
      setReaderChapterHtml(ch?.html ?? null)
    })()
  }, [readerBookId, readerChapterId, readerOpen])

  useEffect(() => {
    return () => {
      if (readerUrl) URL.revokeObjectURL(readerUrl)
    }
  }, [readerUrl])

  async function openReader(book: Book, opts?: { sample?: boolean }) {
    const isSample = Boolean(opts?.sample)
    setReaderIsSample(isSample)
    setReaderBuyLinks(book.buyLinks ?? null)

    // chapter-based reader (sustainable for EPUBs)
    if (
      book.readerMode === 'chapters' &&
      book.fileKey &&
      book.chapters &&
      book.chapters.length > 0
    ) {
      setReaderTitle(book.title)
      // chapters are stored under the stable import key (fileKey)
      setReaderBookId(book.fileKey)
      const sorted = book.chapters.slice().sort((a, b) => a.order - b.order)
      const limited = isSample ? sorted.slice(0, Math.min(1, sorted.length)) : sorted
      setReaderChapters(limited)
      setReaderChapterId(limited[0]!.id)
      setReaderMime('text/html')
      setReaderUrl(null)
      setReaderOpen(true)
      return
    }

    // manual sample text preview
    if (isSample && book.sample?.text?.trim()) {
      const safe = book.sample.text.trim()
      const html = `<p>${safe
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n\n+/g, '</p><p>')
        .replace(/\n/g, '<br/>')}</p>`
      setReaderTitle(book.title)
      setReaderBookId(null)
      setReaderChapters([])
      setReaderChapterId(null)
      setReaderChapterHtml(html)
      setReaderMime('text/html')
      setReaderUrl(null)
      setReaderOpen(true)
      return
    }

    if (!book.fileKey) return
    const loaded = await loadBookFile(book.fileKey)
    if (!loaded) return

    const url = URL.createObjectURL(loaded.blob)
    setReaderTitle(book.title)
    setReaderMime(loaded.mime || book.fileMime || null)
    setReaderUrl(url)
    setReaderOpen(true)
  }

  function closeReader() {
    setReaderOpen(false)
    setReaderTitle('')
    setReaderMime(null)
    setReaderBookId(null)
    setReaderChapterId(null)
    setReaderChapterHtml(null)
    setReaderChapters([])
    setReaderBuyLinks(null)
    setReaderIsSample(false)
    if (readerUrl) URL.revokeObjectURL(readerUrl)
    setReaderUrl(null)
  }

  function nextChapter(delta: -1 | 1) {
    if (!readerChapterId) return
    const idx = readerChapters.findIndex((c) => c.id === readerChapterId)
    if (idx < 0) return
    const next = readerChapters[idx + delta]
    if (!next) return
    setReaderChapterId(next.id)
  }

  async function importEpubAsChapters(args: {
    file: File
    saved: { fileKey: string; fileMime: string; originalFileName: string }
    source: NonNullable<Book['source']>
  }) {
    const { default: ePub } = await import('epubjs')
    const arrayBuffer = await args.file.arrayBuffer()
    const book: any = ePub(arrayBuffer)
    await book.ready
    const nav = await book.loaded.navigation

    const tocItems = (nav?.toc ?? []) as Array<{ href: string; label: string }>
    const chapters: Array<{ id: string; title: string; order: number; href: string }> =
      tocItems.length > 0
        ? tocItems
            .filter((t) => Boolean(t.href))
            .map((t, idx) => ({
              id: crypto.randomUUID(),
              title: (t.label || `Chapter ${idx + 1}`).trim(),
              order: idx,
              href: t.href,
            }))
        : ((book?.spine?.spineItems ?? book?.spine?.items ?? []) as Array<{ href: string }>).map(
            (it, idx) => ({
              id: crypto.randomUUID(),
              title: `Chapter ${idx + 1}`,
              order: idx,
              href: it.href,
            }),
          )

    for (const ch of chapters) {
      const section: any = book.section(ch.href)
      // Prefer epubjs' own renderer when available.
      let html: string | null = null
      if (typeof section?.render === 'function') {
        html = await section.render()
      } else {
        const content: any = await section.load(book.load.bind(book))
        html = content?.documentElement?.outerHTML ?? content?.body?.innerHTML ?? null
      }
      if (!html) html = '<p>(Could not render this chapter.)</p>'
      await saveChapter({
        bookId: args.saved.fileKey,
        chapterId: ch.id,
        order: ch.order,
        title: ch.title,
        html,
      })
      await section.unload()
    }

    props.onAdd({
      title: titleFromFileName(args.saved.originalFileName) || 'Untitled',
      source: args.source,
      originalFileName: args.saved.originalFileName,
      fileKey: args.saved.fileKey,
      fileMime: args.saved.fileMime,
      readerMode: 'chapters',
      chapters: chapters.map(({ id, title, order }) => ({ id, title, order })),
      sample: { title: chapters[0]?.title },
    })
  }

  const active = props.books.filter((b) => !b.finishedAt)
  const finished = props.books.filter((b) => Boolean(b.finishedAt))

  return (
    <PanelShell
      title="Library"
      subtitle="Add romance novels you’re reading. Mark finished to earn a badge + points."
    >
      <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-white/5 to-transparent p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold text-slate-200">Add books</p>
            <div className="flex flex-wrap gap-2">
              <LinkButton href={STORE_LINKS.amazonBooks} label="Amazon Books" variant="ghost" />
              <LinkButton href={STORE_LINKS.barnesNoble} label="Barnes & Noble" variant="ghost" />
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-2xl border border-white/10 bg-white/5 p-1 text-xs">
            {(
              [
                ['manual', 'Manual'],
                ['apple_books', 'Apple Books'],
                ['kindle', 'Kindle'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setAddMode(id)}
                className={classNames(
                  'rounded-xl px-3 py-2 font-semibold transition',
                  addMode === id
                    ? 'bg-white text-slate-950'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {addMode === 'manual' ? (
          <form
            className="mt-4 grid gap-3 md:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault()
              if (!title.trim()) return
              props.onAdd({
                title: title.trim(),
                author: author.trim() || undefined,
                characters: characters.trim() || undefined,
                source: 'manual',
                sample: sampleText.trim() ? { text: sampleText.trim() } : undefined,
                buyLinks:
                  amazonUrl.trim() || appleBooksUrl.trim() || barnesNobleUrl.trim() || libraryUrl.trim()
                    ? {
                        amazon: amazonUrl.trim() || undefined,
                        appleBooks: appleBooksUrl.trim() || undefined,
                        barnesNoble: barnesNobleUrl.trim() || undefined,
                        library: libraryUrl.trim() || undefined,
                      }
                    : undefined,
              })
              setTitle('')
              setAuthor('')
              setCharacters('')
              setAmazonUrl('')
              setAppleBooksUrl('')
              setBarnesNobleUrl('')
              setLibraryUrl('')
              setSampleText('')
            }}
          >
            <label className="grid gap-1 text-xs text-slate-300">
              Title
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. The Hating Game"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300">
              Author (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="e.g. Sally Thorne"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300">
              Characters (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={characters}
                onChange={(e) => setCharacters(e.target.value)}
                placeholder="e.g. Lucy, Joshua"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300 md:col-span-3">
              Sample / hook (optional)
              <textarea
                className="min-h-24 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={sampleText}
                onChange={(e) => setSampleText(e.target.value)}
                placeholder="Paste a short excerpt (a few paragraphs) to hook the reader…"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300 md:col-span-2">
              Amazon link (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={amazonUrl}
                onChange={(e) => setAmazonUrl(e.target.value)}
                placeholder="https://www.amazon.com/…"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300">
              Apple Books link (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={appleBooksUrl}
                onChange={(e) => setAppleBooksUrl(e.target.value)}
                placeholder="https://books.apple.com/…"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300 md:col-span-2">
              Barnes &amp; Noble link (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={barnesNobleUrl}
                onChange={(e) => setBarnesNobleUrl(e.target.value)}
                placeholder="https://www.barnesandnoble.com/…"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-300">
              Library link (optional)
              <input
                className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                value={libraryUrl}
                onChange={(e) => setLibraryUrl(e.target.value)}
                placeholder="Libby / OverDrive / catalog URL"
              />
            </label>
            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
              >
                Add book
              </button>
            </div>
          </form>
        ) : null}

        {addMode === 'kindle' ? (
          <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/30 p-4">
            <p className="text-sm font-semibold text-white">Add from Kindle</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Kindle purchases are usually DRM-protected, so the web app can’t import the actual Kindle file.
              Add the title + a hook excerpt, and attach the Amazon/Kindle page so readers can buy.
            </p>
            <form
              className="mt-4 grid gap-3 md:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (!title.trim()) return
                props.onAdd({
                  title: title.trim(),
                  author: author.trim() || undefined,
                  characters: characters.trim() || undefined,
                  source: 'kindle',
                  sample: sampleText.trim() ? { text: sampleText.trim() } : undefined,
                  buyLinks:
                    amazonUrl.trim() || appleBooksUrl.trim() || barnesNobleUrl.trim() || libraryUrl.trim()
                      ? {
                          amazon: amazonUrl.trim() || undefined,
                          appleBooks: appleBooksUrl.trim() || undefined,
                          barnesNoble: barnesNobleUrl.trim() || undefined,
                          library: libraryUrl.trim() || undefined,
                        }
                      : undefined,
                })
                setTitle('')
                setAuthor('')
                setCharacters('')
                setAmazonUrl('')
                setAppleBooksUrl('')
                setBarnesNobleUrl('')
                setLibraryUrl('')
                setSampleText('')
              }}
            >
              <label className="grid gap-1 text-xs text-slate-300">
                Title
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Fourth Wing"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300">
                Author (optional)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="e.g. Rebecca Yarros"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300">
                Characters (optional)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={characters}
                  onChange={(e) => setCharacters(e.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300 md:col-span-3">
                Sample / hook (optional)
                <textarea
                  className="min-h-24 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  placeholder="Paste a short excerpt to hook the reader…"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300 md:col-span-2">
                Amazon / Kindle link (recommended)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={amazonUrl}
                  onChange={(e) => setAmazonUrl(e.target.value)}
                  placeholder="https://www.amazon.com/…"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300">
                Apple Books link (optional)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={appleBooksUrl}
                  onChange={(e) => setAppleBooksUrl(e.target.value)}
                  placeholder="https://books.apple.com/…"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300 md:col-span-2">
                Barnes &amp; Noble link (optional)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={barnesNobleUrl}
                  onChange={(e) => setBarnesNobleUrl(e.target.value)}
                  placeholder="https://www.barnesandnoble.com/…"
                />
              </label>
              <label className="grid gap-1 text-xs text-slate-300">
                Library link (optional)
                <input
                  className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
                  value={libraryUrl}
                  onChange={(e) => setLibraryUrl(e.target.value)}
                  placeholder="Libby / OverDrive / catalog URL"
                />
              </label>
              <div className="md:col-span-3">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
                >
                  Add Kindle book
                </button>
              </div>
            </form>
          </div>
        ) : null}

        {addMode === 'apple_books' ? (
          <div className="mt-4 rounded-2xl border border-white/10 bg-slate-950/30 p-4">
            <p className="text-sm font-semibold text-white">Add from Apple Books</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Apple Books doesn’t always allow direct export (especially for DRM
              purchases). If your book is exportable, drag it from Apple Books to
              Finder (or use an export option), then import the exported{' '}
              <span className="font-semibold text-white">.epub</span> /{' '}
              <span className="font-semibold text-white">.pdf</span> here.
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
              <button
                type="button"
                className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
                onClick={() => appleBooksInputRef.current?.click()}
              >
                Import exported file(s)
              </button>
              <input
                ref={appleBooksInputRef}
                className="hidden"
                type="file"
                multiple
                accept=".epub,.pdf,application/epub+zip,application/pdf"
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length === 0) return
                  void (async () => {
                    for (const f of files) {
                      const saved = await saveBookFile(f)
                      // Sustainable path: for EPUB, extract chapters and store them (chapter-by-chapter reading)
                      const isEpub =
                        saved.fileMime.includes('epub') || saved.originalFileName.toLowerCase().endsWith('.epub')
                      if (isEpub) {
                        await importEpubAsChapters({ file: f, saved, source: 'apple_books' })
                        continue
                      }
                      props.onAdd({
                        title: titleFromFileName(f.name) || 'Untitled',
                        source: 'apple_books',
                        originalFileName: saved.originalFileName,
                        fileKey: saved.fileKey,
                        fileMime: saved.fileMime,
                        readerMode: 'file',
                      })
                    }
                  })()
                  e.target.value = ''
                }}
              />
              <p className="text-xs text-slate-400">
                If import fails, it’s usually DRM—try a non-DRM file.
              </p>
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-7 grid gap-6 lg:grid-cols-2">
        <div>
          <p className="text-sm font-semibold text-white">Currently reading</p>
          <div className="mt-3 grid gap-3">
            {active.length === 0 ? (
              <p className="text-sm text-slate-400">Add your first book above.</p>
            ) : (
              active.map((b) => (
                <div
                  key={b.id}
                  className="rounded-3xl border border-white/10 bg-gradient-to-b from-white/10 to-slate-950/40 p-5"
                >
                  <p className="text-sm font-semibold text-white">{b.title}</p>
                  <p className="mt-1 text-xs text-slate-300">
                    {b.author ? b.author : '—'}
                    {b.characters ? ` • ${b.characters}` : ''}
                  </p>
                  {b.source || b.originalFileName ? (
                    <p className="mt-2 text-xs text-slate-400">
                      {b.source ? (
                        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-semibold text-slate-200">
                          {b.source === 'apple_books'
                            ? 'Apple Books'
                            : b.source === 'kindle'
                              ? 'Kindle'
                              : b.source === 'upload'
                                ? 'Upload'
                                : 'Manual'}
                        </span>
                      ) : null}{' '}
                      {b.originalFileName ? (
                        <span className="text-slate-500">• {b.originalFileName}</span>
                      ) : null}
                    </p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {b.sample?.text?.trim() || (b.readerMode === 'chapters' && b.chapters?.length) ? (
                      <button
                        type="button"
                        className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
                        onClick={() => void openReader(b, { sample: true })}
                      >
                        Preview
                      </button>
                    ) : null}
                    {b.fileKey ? (
                      <button
                        type="button"
                        className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
                        onClick={() => void openReader(b)}
                      >
                        Read
                      </button>
                    ) : null}
                    {b.buyLinks?.amazon ? <LinkButton href={b.buyLinks.amazon} label="Amazon" /> : null}
                    {b.buyLinks?.appleBooks ? (
                      <LinkButton href={b.buyLinks.appleBooks} label="Apple Books" />
                    ) : null}
                    {b.buyLinks?.barnesNoble ? (
                      <LinkButton href={b.buyLinks.barnesNoble} label="B&N" />
                    ) : null}
                    {b.buyLinks?.library ? <LinkButton href={b.buyLinks.library} label="Library" /> : null}
                    <button
                      type="button"
                      className="rounded-xl bg-gradient-to-r from-pink-400 to-indigo-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-pink-500/10 hover:opacity-95"
                      onClick={() => props.onFinish(b.id)}
                    >
                      Mark finished (earn badge)
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <p className="text-sm font-semibold text-white">Finished</p>
          <div className="mt-3 grid gap-3">
            {finished.length === 0 ? (
              <p className="text-sm text-slate-400">No finished books yet.</p>
            ) : (
              finished.map((b) => (
                <div
                  key={b.id}
                  className="rounded-3xl border border-white/10 bg-white/5 p-5"
                >
                  <p className="text-sm font-semibold text-white">{b.title}</p>
                  <p className="mt-1 text-xs text-slate-300">
                    {b.author ? b.author : '—'}
                    {b.characters ? ` • ${b.characters}` : ''}
                  </p>
                  {b.source || b.originalFileName ? (
                    <p className="mt-2 text-xs text-slate-400">
                      {b.source ? (
                        <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-semibold text-slate-200">
                          {b.source === 'apple_books'
                            ? 'Apple Books'
                            : b.source === 'kindle'
                              ? 'Kindle'
                              : b.source === 'upload'
                                ? 'Upload'
                                : 'Manual'}
                        </span>
                      ) : null}{' '}
                      {b.originalFileName ? (
                        <span className="text-slate-500">• {b.originalFileName}</span>
                      ) : null}
                    </p>
                  ) : null}
                  {b.fileKey ? (
                    <div className="mt-3">
                      <button
                        type="button"
                        className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
                        onClick={() => void openReader(b)}
                      >
                        Read
                      </button>
                    </div>
                  ) : null}
                  {b.buyLinks?.amazon || b.buyLinks?.appleBooks || b.buyLinks?.barnesNoble || b.buyLinks?.library ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {b.buyLinks?.amazon ? <LinkButton href={b.buyLinks.amazon} label="Amazon" /> : null}
                      {b.buyLinks?.appleBooks ? (
                        <LinkButton href={b.buyLinks.appleBooks} label="Apple Books" />
                      ) : null}
                      {b.buyLinks?.barnesNoble ? (
                        <LinkButton href={b.buyLinks.barnesNoble} label="B&N" />
                      ) : null}
                      {b.buyLinks?.library ? <LinkButton href={b.buyLinks.library} label="Library" /> : null}
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {readerOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/70 backdrop-blur"
            onClick={closeReader}
            aria-label="Close reader"
          />
          <div className="relative z-10 w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-slate-950/80 shadow-2xl shadow-black/50">
            <div className="flex items-center justify-between gap-3 border-b border-white/10 bg-white/5 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{readerTitle || 'Reader'}</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  {readerBookId && readerChapters.length > 0
                    ? 'Chapters'
                    : readerMime?.includes('pdf')
                      ? 'PDF'
                      : readerMime?.includes('epub')
                        ? 'EPUB'
                        : 'File'}
                  {readerIsSample ? ' • Sample' : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {readerBuyLinks?.amazon ? (
                  <LinkButton href={readerBuyLinks.amazon} label="Buy (Amazon)" variant="solid" />
                ) : null}
                {readerBuyLinks?.appleBooks ? (
                  <LinkButton href={readerBuyLinks.appleBooks} label="Buy (Apple Books)" />
                ) : null}
                {readerBuyLinks?.barnesNoble ? (
                  <LinkButton href={readerBuyLinks.barnesNoble} label="Buy (B&N)" />
                ) : null}
                {readerBuyLinks?.library ? (
                  <LinkButton href={readerBuyLinks.library} label="Library" />
                ) : null}
                {readerBookId && readerChapters.length > 0 ? (
                  <>
                    <button
                      type="button"
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-40"
                      onClick={() => nextChapter(-1)}
                      disabled={readerChapters.findIndex((c) => c.id === readerChapterId) <= 0}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-40"
                      onClick={() => nextChapter(1)}
                      disabled={
                        readerChapters.findIndex((c) => c.id === readerChapterId) >=
                        readerChapters.length - 1
                      }
                    >
                      Next
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10"
                  onClick={closeReader}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="h-[70vh] bg-slate-950">
              {readerBookId && readerChapters.length > 0 ? (
                <div className="h-full overflow-auto px-6 py-6">
                  <div className="mx-auto max-w-2xl">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-slate-300">
                        {(() => {
                          const idx = readerChapters.findIndex((c) => c.id === readerChapterId)
                          const title = readerChapters[idx]?.title ?? 'Chapter'
                          return `${idx + 1}/${readerChapters.length} • ${title}`
                        })()}
                      </p>
                    </div>
                    <div className="text-sm leading-relaxed text-slate-100">
                      <div
                        className="[&_*]:max-w-full [&_a]:text-cyan-200 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_p]:my-4 [&_hr]:my-6 [&_hr]:border-white/10 [&_img]:my-5 [&_img]:rounded-xl [&_blockquote]:border-l-2 [&_blockquote]:border-white/15 [&_blockquote]:pl-4 [&_blockquote]:text-slate-200"
                        dangerouslySetInnerHTML={{ __html: readerChapterHtml ?? '<p>Loading…</p>' }}
                      />
                    </div>
                    {readerIsSample ? (
                      <div className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-4">
                        <p className="text-sm font-semibold text-white">Want to keep reading?</p>
                        <p className="mt-1 text-sm text-slate-300">
                          Grab the full book using the buy buttons above.
                        </p>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {readerUrl && readerMime?.includes('pdf') ? (
                <iframe title="PDF reader" src={readerUrl} className="h-full w-full" />
              ) : null}

              {readerUrl && readerMime?.includes('epub') ? (
                <div ref={epubContainerRef} className="h-full w-full" />
              ) : null}

              {readerUrl && readerMime && !readerMime.includes('pdf') && !readerMime.includes('epub') ? (
                <div className="flex h-full items-center justify-center p-6 text-center">
                  <div>
                    <p className="text-sm font-semibold text-white">Preview not supported</p>
                    <p className="mt-1 text-sm text-slate-300">
                      This file type can’t be rendered in-app yet.
                    </p>
                    <a
                      className="mt-4 inline-flex rounded-xl bg-white px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-slate-100"
                      href={readerUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open in new tab
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </PanelShell>
  )
}

function RewardsPanel(props: { badges: { id: string; title: string; subtitle?: string }[]; pointsTotal: number }) {
  return (
    <PanelShell
      title="Rewards"
      subtitle="Badges are earned per finished book. Points help you stay motivated."
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-stretch">
        <div className="flex-1 rounded-2xl border border-white/10 bg-slate-950/40 p-5">
          <p className="text-xs text-slate-300">Total points</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-white">
            {props.pointsTotal}
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Earn <span className="font-semibold text-white">100</span> points per
            book, plus small bonuses.
          </p>
        </div>
        <div className="flex-1 rounded-2xl border border-white/10 bg-slate-950/40 p-5">
          <p className="text-xs text-slate-300">Badges</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-white">
            {props.badges.length}
          </p>
          <p className="mt-2 text-sm text-slate-300">
            Each completed book becomes a badge.
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {props.badges.length === 0 ? (
          <p className="text-sm text-slate-400">
            Finish a book to earn your first badge.
          </p>
        ) : (
          props.badges.map((b) => (
            <div
              key={b.id}
              className="rounded-3xl border border-white/10 bg-gradient-to-b from-white/10 to-white/5 p-5"
            >
              <div className="flex items-center justify-between">
                <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-pink-400 to-indigo-400 shadow-lg shadow-pink-400/10" />
                <span className="text-xs font-semibold text-rose-200">Badge</span>
              </div>
              <p className="mt-4 text-sm font-semibold text-white">{b.title}</p>
              <p className="mt-1 text-xs text-slate-300">{b.subtitle ?? ''}</p>
            </div>
          ))
        )}
      </div>
    </PanelShell>
  )
}
