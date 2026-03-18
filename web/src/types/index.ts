export interface MetalPrice {
  key: string
  name: string
  nameEn: string
  cashUSD: number
  threeMonthUSD: number
  displayUnit: 'kg' | 'g'
  jpyRate: number
  cashJPY: number
  threeMonthJPY: number
  contango: number
  isLME: boolean
  updatedAt: string
}

export interface PricesResponse {
  metals: MetalPrice[]
  usdjpy: number
  updatedAt: string
}
