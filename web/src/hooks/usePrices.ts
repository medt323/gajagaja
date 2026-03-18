import { useQuery } from '@tanstack/react-query'
import type { PricesResponse } from '../types'

const API_BASE = '/api'

export function usePrices() {
  return useQuery({
    queryKey: ['prices'],
    queryFn: async (): Promise<PricesResponse> => {
      const res = await fetch(`${API_BASE}/prices`)
      if (!res.ok) throw new Error('価格の取得に失敗しました')
      return res.json()
    },
    refetchInterval: 5 * 60_000,
    refetchIntervalInBackground: true,
  })
}

export interface HistoryPoint { date: string; cashJPY: number; threeMonthJPY: number }

export interface ForecastPoint { date: string; forecastJPY: number }

export interface HistoryResponse {
  key: string
  history: HistoryPoint[]
  forecast: ForecastPoint[]
  displayUnit: string
  isLME: boolean
  usdjpy: number
}

export interface MetalTatene {
  todayTatene: number | null
  prevTatene: number | null
  changeFromYesterday: number | null
  signal: 'up' | 'down' | null
  historicalTatene: Array<{ date: string; tatene: number }>
  futureTatene: Array<{ date: string; tatene: number }>
  note: string
}

export interface TateneResponse {
  copper: MetalTatene
  aluminum: MetalTatene
  brass: MetalTatene
  usdjpy: number
  updatedAt: string
  signalThreshold: number
}

export function useTatene() {
  return useQuery({
    queryKey: ['tatene'],
    queryFn: async (): Promise<TateneResponse> => {
      const res = await fetch(`${API_BASE}/tatene`)
      if (!res.ok) throw new Error('建値取得失敗')
      return res.json()
    },
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  })
}

export function useMetalHistory(key: string | null) {
  return useQuery({
    queryKey: ['history', key],
    queryFn: async (): Promise<HistoryResponse> => {
      const res = await fetch(`${API_BASE}/metals/${key}/history`)
      if (!res.ok) throw new Error('履歴取得失敗')
      return res.json()
    },
    enabled: !!key,
    staleTime: 5 * 60_000,
  })
}
