import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'

const app = new Hono()
app.use('*', cors())

const TROY_OZ_TO_GRAM = 31.1035
const CACHE_TTL = 5 * 60 * 1000
const UA = { 'User-Agent': 'Mozilla/5.0' }

// ——— メタル定義 ———
const LME_METALS = {
  copper:   { name: '銅',       nameEn: 'Copper',    field: 'LME_Cu_cash' },
  aluminum: { name: 'アルミ',   nameEn: 'Aluminum',  field: 'LME_Al_cash' },
  zinc:     { name: '亜鉛',     nameEn: 'Zinc',      field: 'LME_Zn_cash' },
  lead:     { name: '鉛',       nameEn: 'Lead',      field: 'LME_Pb_cash' },
  nickel:   { name: 'ニッケル', nameEn: 'Nickel',    field: 'LME_Ni_cash' },
  tin:      { name: '錫',       nameEn: 'Tin',       field: 'LME_Sn_cash' },
} as const

const PRECIOUS_METALS = {
  gold:   { name: '金', nameEn: 'Gold',   stooq: 'gc.f',  unit: 'usd/oz'   as const },
  silver: { name: '銀', nameEn: 'Silver', stooq: 'si.f',  unit: 'cents/oz' as const },
} as const

type LMEKey     = keyof typeof LME_METALS
type PreciousKey = keyof typeof PRECIOUS_METALS
type MetalKey   = LMEKey | PreciousKey

// ——— CME先物フォワードカーブ定義 ———
// Yahoo Finance上でCME/COMEXに上場されているLME系先物
const CME_FUTURES: Record<string, { base: string; exchange: string; unit: 'usd_lb' | 'usd_tonne' | 'usd_oz' | 'cents_oz' }> = {
  copper:   { base: 'HG',  exchange: 'CMX', unit: 'usd_lb'    },  // COMEX copper (USD/lb)
  aluminum: { base: 'ALI', exchange: 'CMX', unit: 'usd_tonne' },  // CME LME Aluminum (USD/tonne)
  gold:     { base: 'GC',  exchange: 'CMX', unit: 'usd_oz'    },  // COMEX gold (USD/troy oz)
  silver:   { base: 'SI',  exchange: 'CMX', unit: 'cents_oz'  },  // COMEX silver (cents/troy oz)
}

// 限月コード (1月=F ... 12月=Z)
const MONTH_CODES = ['F','G','H','J','K','M','N','Q','U','V','X','Z']

function buildContractMonths(from: Date, count: number): Array<{ symbol: string; date: string }> {
  const result: Array<{ symbol: string; date: string }> = []
  const d = new Date(from)
  d.setDate(1)
  d.setMonth(d.getMonth() + 1) // 翌月から開始
  for (let i = 0; i < count; i++) {
    const yr2 = String(d.getFullYear()).slice(-2)
    const code = MONTH_CODES[d.getMonth()]
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    result.push({
      symbol: `${code}${yr2}`,
      date: `${d.getFullYear()}-${mm}-15`,
    })
    d.setMonth(d.getMonth() + 1)
  }
  return result
}

const cmeCache = new Map<string, { data: Array<{ date: string; forecastJPY: number }>; at: number }>()

async function fetchCMEForwardCurve(
  key: string,
  usdjpy: number
): Promise<Array<{ date: string; forecastJPY: number }>> {
  const cached = cmeCache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.data

  const cfg = CME_FUTURES[key]
  if (!cfg) return []

  const months = buildContractMonths(new Date(), 12)
  const results: Array<{ date: string; forecastJPY: number }> = []

  for (const m of months) {
    const sym = `${cfg.base}${m.symbol}.${cfg.exchange}`
    try {
      const res = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?range=1d&interval=1d`,
        { headers: UA }
      )
      if (!res.ok) continue
      const json = await res.json() as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> } }
      const price = json?.chart?.result?.[0]?.meta?.regularMarketPrice
      if (!price) continue

      let forecastJPY: number
      if (cfg.unit === 'usd_oz') {
        forecastJPY = Math.round(price * usdjpy / TROY_OZ_TO_GRAM * 10) / 10
      } else if (cfg.unit === 'cents_oz') {
        forecastJPY = Math.round(price / 100 * usdjpy / TROY_OZ_TO_GRAM * 10) / 10
      } else {
        const priceUSDTonne = cfg.unit === 'usd_lb' ? price * 2204.62 : price
        forecastJPY = Math.round(priceUSDTonne * usdjpy / 1000 * 10) / 10
      }
      results.push({ date: m.date, forecastJPY })
    } catch { /* skip */ }
  }

  cmeCache.set(key, { data: results, at: Date.now() })
  return results
}

// ——— Westmetall スクレイパー ———
function parsePrice(s: string): number {
  return parseFloat(s.replace(/,/g, ''))
}

function parseWestmetallRows(html: string): Array<{ date: string; cash: number; threeMonth: number }> {
  const rows: Array<{ date: string; cash: number; threeMonth: number }> = []
  const rowRe = /<tr[^>]*>(.*?)<\/tr>/gs
  const cellRe = /<td[^>]*>(.*?)<\/td>/gs

  for (const rowMatch of html.matchAll(rowRe)) {
    const cells: string[] = []
    for (const cellMatch of rowMatch[1].matchAll(cellRe)) {
      cells.push(cellMatch[1].replace(/<[^>]+>/g, '').trim())
    }
    if (cells.length < 3) continue

    // "17. March 2026" → "2026-03-17"
    const dateMatch = cells[0].match(/(\d+)\.\s+(\w+)\s+(\d{4})/)
    if (!dateMatch) continue

    const monthMap: Record<string, string> = {
      January:'01', February:'02', March:'03', April:'04',
      May:'05', June:'06', July:'07', August:'08',
      September:'09', October:'10', November:'11', December:'12',
    }
    const month = monthMap[dateMatch[2]]
    if (!month) continue

    const day = dateMatch[1].padStart(2, '0')
    const date = `${dateMatch[3]}-${month}-${day}`
    const cash = parsePrice(cells[1])
    const threeMonth = parsePrice(cells[2])
    if (!isNaN(cash) && !isNaN(threeMonth) && cash > 0) {
      rows.push({ date, cash, threeMonth })
    }
  }
  return rows
}

async function fetchWestmetallHistory(field: string): Promise<Array<{ date: string; cash: number; threeMonth: number }>> {
  const url = `https://www.westmetall.com/en/markdaten.php?action=table&field=${field}`
  const res = await fetch(url, { headers: UA })
  if (!res.ok) throw new Error(`Westmetall: ${res.status}`)
  const html = await res.text()
  return parseWestmetallRows(html)
}

// ——— Stooq（金・銀用） ———
async function stooqSpot(symbol: string): Promise<number | null> {
  const url = `https://stooq.com/q/l/?s=${symbol}&f=sd2t2ohlcv&h&e=csv`
  const res = await fetch(url, { headers: UA })
  if (!res.ok) return null
  const csv = await res.text()
  const lines = csv.trim().split('\n')
  if (lines.length < 2) return null
  const cols = lines[1].split(',')
  if (cols[1] === 'N/D') return null
  const v = parseFloat(cols[6])
  return isNaN(v) ? null : v
}

// ——— 為替 ———
let rateCache: { rate: number; at: number } | null = null

async function fetchUSDJPY(): Promise<number> {
  if (rateCache && Date.now() - rateCache.at < CACHE_TTL) return rateCache.rate
  const res = await fetch('https://api.exchangerate-api.com/v4/latest/USD')
  const json = await res.json() as { rates: { JPY: number } }
  rateCache = { rate: json.rates.JPY, at: Date.now() }
  return json.rates.JPY
}

// ——— キャッシュ ———
let overviewStore: { data: OverviewEntry[]; at: number } | null = null

interface OverviewEntry {
  key: string
  name: string
  nameEn: string
  cashUSD: number
  threeMonthUSD: number
  displayUnit: 'kg' | 'g'
  jpyRate: number
  cashJPY: number
  threeMonthJPY: number
  contango: number  // 3month - cash, JPY単位
  isLME: boolean
  updatedAt: string
}

const histCache = new Map<string, { data: Array<{ date: string; cash: number; threeMonth: number }>; at: number }>()

async function fetchYahooHistory(symbol: string): Promise<Array<{ date: string; cash: number; threeMonth: number }>> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=3mo&interval=1d`
  const res = await fetch(url, { headers: UA })
  if (!res.ok) return []
  const json = await res.json() as {
    chart?: { result?: Array<{
      timestamp?: number[]
      indicators?: { quote?: Array<{ close?: (number | null)[] }> }
    }> }
  }
  const result = json?.chart?.result?.[0]
  if (!result) return []
  const timestamps = result.timestamp ?? []
  const closes = result.indicators?.quote?.[0]?.close ?? []
  const rows: Array<{ date: string; cash: number; threeMonth: number }> = []
  for (let i = 0; i < timestamps.length; i++) {
    const close = closes[i]
    if (close == null || isNaN(close)) continue
    const date = new Date(timestamps[i] * 1000).toISOString().slice(0, 10)
    rows.push({ date, cash: close, threeMonth: close })
  }
  return rows.reverse()  // Westmetall と同じく新しい順で返す
}

async function getHistory(key: string): Promise<Array<{ date: string; cash: number; threeMonth: number }>> {
  const cached = histCache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL) return cached.data

  let data: Array<{ date: string; cash: number; threeMonth: number }> = []

  if (key in LME_METALS) {
    const metal = LME_METALS[key as LMEKey]
    data = await fetchWestmetallHistory(metal.field)
  } else if (key === 'gold') {
    data = await fetchYahooHistory('GC=F')   // USD/oz
  } else if (key === 'silver') {
    data = await fetchYahooHistory('SI=F')   // cents/oz → コード側で変換
  }

  histCache.set(key, { data, at: Date.now() })
  return data
}

// ——— 概要データ構築 ———
async function buildOverview(): Promise<OverviewEntry[]> {
  if (overviewStore && Date.now() - overviewStore.at < CACHE_TTL) return overviewStore.data

  const usdjpy = await fetchUSDJPY()
  const now = new Date().toISOString()
  const entries: OverviewEntry[] = []

  // LMEメタル: Westmetallから一括取得（overview page）
  const overviewRes = await fetch('https://www.westmetall.com/en/markdaten.php', { headers: UA })
  if (overviewRes.ok) {
    const html = await overviewRes.text()
    const rowRe = /<tr[^>]*>(.*?)<\/tr>/gs
    const cellRe = /<td[^>]*>(.*?)<\/td>/gs

    const targetMap: Record<string, LMEKey> = {
      'Copper': 'copper', 'Aluminium': 'aluminum', 'Zinc': 'zinc',
      'Lead': 'lead', 'Nickel': 'nickel', 'Tin': 'tin',
    }
    const found = new Set<string>()

    for (const rowMatch of html.matchAll(rowRe)) {
      if (found.size === 6) break // 全金属取得済み
      const cells: string[] = []
      for (const cellMatch of rowMatch[1].matchAll(cellRe)) {
        cells.push(cellMatch[1].replace(/<[^>]+>/g, '').trim())
      }
      if (cells.length < 3) continue
      const key = targetMap[cells[0]]
      if (!key || found.has(key)) continue

      const cash = parsePrice(cells[1])
      const threeMonth = parsePrice(cells[2])
      // LME在庫テーブルの値は非常に大きい（100,000+ton）か小さすぎるので除外
      if (isNaN(cash) || cash < 500 || cash > 100_000) continue

      const cashJPY     = Math.round(cash * usdjpy / 1000 * 10) / 10
      const threeMonthJPY = Math.round(threeMonth * usdjpy / 1000 * 10) / 10
      const metal = LME_METALS[key]
      entries.push({
        key,
        name: metal.name,
        nameEn: metal.nameEn,
        cashUSD: cash,
        threeMonthUSD: threeMonth,
        displayUnit: 'kg',
        jpyRate: Math.round(usdjpy * 100) / 100,
        cashJPY,
        threeMonthJPY,
        contango: Math.round((threeMonthJPY - cashJPY) * 10) / 10,
        isLME: true,
        updatedAt: now,
      })
      found.add(key)
    }
  }

  // 金・銀: Stooq
  const precious: Array<[PreciousKey, string, 'usd/oz' | 'cents/oz']> = [
    ['gold',   'gc.f', 'usd/oz'],
    ['silver', 'si.f', 'cents/oz'],
  ]
  for (const [key, stooqSym, unit] of precious) {
    try {
      const raw = await stooqSpot(stooqSym)
      if (raw == null) continue
      const priceUSD = unit === 'cents/oz' ? raw / 100 : raw
      const jpyPerG  = Math.round(priceUSD * usdjpy / TROY_OZ_TO_GRAM * 10) / 10
      const metal    = PRECIOUS_METALS[key]
      entries.push({
        key,
        name: metal.name,
        nameEn: metal.nameEn,
        cashUSD: priceUSD,
        threeMonthUSD: priceUSD, // 先物データなし
        displayUnit: 'g',
        jpyRate: Math.round(usdjpy * 100) / 100,
        cashJPY: jpyPerG,
        threeMonthJPY: jpyPerG,
        contango: 0,
        isLME: false,
        updatedAt: now,
      })
    } catch { /* skip */ }
  }

  overviewStore = { data: entries, at: Date.now() }
  return entries
}

// ——— 建値計算定数 ———
const TTS_MARGIN_JPY = 1.0  // TTS = 仲値 + 1円
const SIGNAL_THRESHOLD = 20 // 改定シグナル閾値 (円/kg)

const TATENE_CONFIG = {
  copper:   { premiumUSD: 250, label: '銅',   note: 'LME Cash + $250/t' },
  aluminum: { premiumUSD: 100, label: 'アルミ', note: 'LME Cash + $100/t' },
  zinc:     { premiumUSD: 100, label: '亜鉛',  note: 'LME Cash + $100/t' },
} as const

// 真鍮(MS58): Cu58% + Zn42%
const BRASS_CU_RATIO = 0.58
const BRASS_ZN_RATIO = 0.42

function calcTatene(lmeUSDPerTonne: number, premiumUSD: number, usdjpy: number): number {
  const tts = usdjpy + TTS_MARGIN_JPY
  return Math.round((lmeUSDPerTonne + premiumUSD) * tts / 1000)
}

// CME先物からraw USD/t を取得（銅: usd_lb → ×2204.62、アルミ: usd_tonne → そのまま）
async function fetchCMERawPrices(key: string): Promise<Array<{ date: string; usdPerTonne: number }>> {
  const cfg = CME_FUTURES[key]
  if (!cfg) return []
  const months = buildContractMonths(new Date(), 12)
  const results: Array<{ date: string; usdPerTonne: number }> = []
  for (const m of months) {
    const sym = `${cfg.base}${m.symbol}.${cfg.exchange}`
    try {
      const res = await fetch(
        `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?range=1d&interval=1d`,
        { headers: UA }
      )
      if (!res.ok) continue
      const json = await res.json() as { chart?: { result?: Array<{ meta?: { regularMarketPrice?: number } }> } }
      const price = json?.chart?.result?.[0]?.meta?.regularMarketPrice
      if (!price) continue
      const usdPerTonne = cfg.unit === 'usd_lb' ? price * 2204.62 : price
      results.push({ date: m.date, usdPerTonne })
    } catch { /* skip */ }
  }
  return results
}

interface MetalTateneResult {
  todayTatene: number | null
  prevTatene: number | null
  changeFromYesterday: number | null
  signal: 'up' | 'down' | null
  historicalTatene: Array<{ date: string; tatene: number }>
  futureTatene: Array<{ date: string; tatene: number }>
  note: string
}

async function buildMetalTatene(
  key: 'copper' | 'aluminum',
  usdjpy: number
): Promise<MetalTateneResult> {
  const cfg = TATENE_CONFIG[key]
  const [history, futurePrices] = await Promise.all([
    getHistory(key),
    fetchCMERawPrices(key),
  ])
  const sorted = history.slice(0, 90).reverse()
  const historicalTatene = sorted.slice(-30).map((r) => ({
    date: r.date,
    tatene: calcTatene(r.cash, cfg.premiumUSD, usdjpy),
  }))
  const latest = sorted[sorted.length - 1]
  const prev   = sorted[sorted.length - 2]
  const todayTatene = latest ? calcTatene(latest.cash, cfg.premiumUSD, usdjpy) : null
  const prevTatene  = prev   ? calcTatene(prev.cash,   cfg.premiumUSD, usdjpy) : null
  const changeFromYesterday = todayTatene != null && prevTatene != null ? todayTatene - prevTatene : null
  const signal = changeFromYesterday != null && Math.abs(changeFromYesterday) >= SIGNAL_THRESHOLD
    ? (changeFromYesterday > 0 ? 'up' : 'down') as 'up' | 'down'
    : null
  const futureTatene = futurePrices.map((p) => ({
    date: p.date,
    tatene: calcTatene(p.usdPerTonne, cfg.premiumUSD, usdjpy),
  }))
  return { todayTatene, prevTatene, changeFromYesterday, signal, historicalTatene, futureTatene, note: cfg.note }
}

async function buildBrassTatene(
  cuHistory: Array<{ date: string; cash: number; threeMonth: number }>,
  znHistory: Array<{ date: string; cash: number; threeMonth: number }>,
  cuFuture: Array<{ date: string; usdPerTonne: number }>,
  znLatestCash: number,
  usdjpy: number
): Promise<MetalTateneResult> {
  const cuCfg = TATENE_CONFIG['copper']
  const znCfg = TATENE_CONFIG['zinc']

  const brassCalc = (cuUSD: number, znUSD: number) =>
    Math.round(
      (BRASS_CU_RATIO * calcTatene(cuUSD, cuCfg.premiumUSD, usdjpy) +
       BRASS_ZN_RATIO * calcTatene(znUSD, znCfg.premiumUSD, usdjpy))
    )

  // 銅・亜鉛履歴をdateで結合
  const znMap = new Map(znHistory.map((r) => [r.date, r.cash]))
  const cuSorted = cuHistory.slice(0, 90).reverse()
  const historicalTatene = cuSorted.slice(-30)
    .filter((r) => znMap.has(r.date))
    .map((r) => ({ date: r.date, tatene: brassCalc(r.cash, znMap.get(r.date)!) }))

  const cuLatest = cuSorted[cuSorted.length - 1]
  const cuPrev   = cuSorted[cuSorted.length - 2]
  const znPrev   = znHistory[1]  // index0=newest(未reverse), index1=前日
  const todayTatene = cuLatest ? brassCalc(cuLatest.cash, znLatestCash) : null
  const prevTatene  = cuPrev && znPrev ? brassCalc(cuPrev.cash, znPrev.cash) : null
  const changeFromYesterday = todayTatene != null && prevTatene != null ? todayTatene - prevTatene : null
  const signal = changeFromYesterday != null && Math.abs(changeFromYesterday) >= SIGNAL_THRESHOLD
    ? (changeFromYesterday > 0 ? 'up' : 'down') as 'up' | 'down'
    : null

  // 将来: 銅CME先物 + 亜鉛は現在値固定
  const futureTatene = cuFuture.map((p) => ({
    date: p.date,
    tatene: brassCalc(p.usdPerTonne, znLatestCash),
  }))

  return {
    todayTatene, prevTatene, changeFromYesterday, signal,
    historicalTatene, futureTatene,
    note: `Cu${BRASS_CU_RATIO * 100}%×銅建値 + Zn${BRASS_ZN_RATIO * 100}%×亜鉛建値（MS58）`,
  }
}

// ——— /api/tatene ———
app.get('/api/tatene', async (c) => {
  const [usdjpy, cuHistory, znHistory, cuFuture] = await Promise.all([
    fetchUSDJPY(),
    getHistory('copper'),
    getHistory('zinc'),
    fetchCMERawPrices('copper'),
  ])

  const znSorted = znHistory.slice(0, 90).reverse()
  const znLatestCash = znSorted[znSorted.length - 1]?.cash ?? 0

  const [copper, aluminum, brass] = await Promise.all([
    buildMetalTatene('copper', usdjpy),
    buildMetalTatene('aluminum', usdjpy),
    buildBrassTatene(cuHistory, znHistory, cuFuture, znLatestCash, usdjpy),
  ])

  return c.json({
    copper,
    aluminum,
    brass,
    usdjpy: Math.round(usdjpy * 100) / 100,
    updatedAt: new Date().toISOString(),
    signalThreshold: SIGNAL_THRESHOLD,
  })
})

// ——— /api/prices ———
app.get('/api/prices', async (c) => {
  const usdjpy = await fetchUSDJPY()
  const entries = await buildOverview()
  return c.json({
    metals: entries,
    usdjpy: Math.round(usdjpy * 100) / 100,
    updatedAt: new Date().toISOString(),
  })
})

// ——— /api/metals/:key/history ———
app.get('/api/metals/:key/history', async (c) => {
  const key = c.req.param('key') as MetalKey
  const isLME = key in LME_METALS

  const [rows, usdjpy] = await Promise.all([getHistory(key), fetchUSDJPY()])
  const isPerGram = (key === 'gold' || key === 'silver')
  const hasCME = key in CME_FUTURES

  // SI=F は cents/oz で返ってくるので USD/oz に換算してから g 単価へ
  const toJPY = (raw: number) => {
    if (isPerGram) {
      const usdPerOz = key === 'silver' ? raw / 100 : raw
      return Math.round(usdPerOz * usdjpy / TROY_OZ_TO_GRAM * 10) / 10
    }
    return Math.round(raw * usdjpy / 1000 * 10) / 10
  }

  const sorted = rows.slice(0, 90).reverse()
  const history = sorted.map((r) => ({
    date: r.date,
    cashJPY: toJPY(r.cash),
    threeMonthJPY: toJPY(r.threeMonth),
  }))

  // ——— フォワードカーブ ———
  let forecast: Array<{ date: string; forecastJPY: number }> = []

  if (hasCME) {
    // 銅・アルミ: Yahoo Finance から実際の限月別先物価格を取得
    // 今日の現物価格を起点として追加し、履歴との連続性を持たせる
    const latestRow = sorted[sorted.length - 1]
    if (latestRow) {
      forecast.push({ date: latestRow.date, forecastJPY: toJPY(latestRow.cash) })
    }
    const cmePoints = await fetchCMEForwardCurve(key, usdjpy)
    forecast.push(...cmePoints)
  } else if (isLME && sorted.length > 0) {
    // その他LMEメタル: 過去の3ヶ月先物価格を91日シフトで近似（外挿なし）
    const SHIFT_DAYS = 91
    const today = new Date().toISOString().slice(0, 10)
    for (const row of sorted) {
      const sourceDate = new Date(row.date)
      sourceDate.setDate(sourceDate.getDate() + SHIFT_DAYS)
      const forecastDate = sourceDate.toISOString().slice(0, 10)
      if (forecastDate < today) continue  // 過去の日付は除外
      forecast.push({ date: forecastDate, forecastJPY: toJPY(row.threeMonth) })
    }
    forecast.sort((a, b) => a.date.localeCompare(b.date))
  }

  return c.json({
    key,
    history,
    forecast,
    displayUnit: isPerGram ? 'g' : 'kg',
    isLME,
    usdjpy: Math.round(usdjpy * 100) / 100,
  })
})

const port = 3000
console.log(`gajagaja API server running on http://localhost:${port}`)
serve({ fetch: app.fetch, port })
