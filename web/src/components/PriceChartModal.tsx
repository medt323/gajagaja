import {
  Modal, ModalOverlay, ModalContent, ModalHeader,
  ModalBody, ModalCloseButton, Spinner, Flex, Text, Box, HStack, Input, Badge,
} from '@chakra-ui/react'
import { useState, useEffect } from 'react'
import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, ReferenceArea, Legend,
} from 'recharts'
import { useMetalHistory } from '../hooks/usePrices'
import type { MetalPrice } from '../types'

interface Props {
  metal: MetalPrice | null
  initialBuyPrice: number | null
  onClose: () => void
}

export function PriceChartModal({ metal, initialBuyPrice, onClose }: Props) {
  const { data, isLoading } = useMetalHistory(metal?.key ?? null)
  const [buyPrice, setBuyPrice] = useState('')

  useEffect(() => {
    if (metal) {
      setBuyPrice(initialBuyPrice != null ? String(initialBuyPrice) : '')
    }
  }, [metal?.key])

  const buyNum = parseFloat(buyPrice)
  const displayUnit = data?.displayUnit ?? metal?.displayUnit ?? 'kg'

  const chartData = [
    ...(data?.history.map((p) => ({
      date: p.date,
      現物: p.cashJPY,
      '3ヶ月先物': data.isLME ? p.threeMonthJPY : undefined,
      予測: undefined as number | undefined,
    })) ?? []),
    ...(data?.forecast.map((p) => ({
      date: p.date,
      現物: undefined as number | undefined,
      '3ヶ月先物': undefined as number | undefined,
      予測: p.forecastJPY,
    })) ?? []),
  ]

  // X軸ラベル: 年が変わる場合は年も表示
  const formatDate = (date: string) => {
    const [y, m, d] = date.split('-')
    const currentYear = new Date().getFullYear().toString()
    return y === currentYear ? `${m}/${d}` : `${y.slice(2)}/${m}/${d}`
  }

  // X軸に表示するインターバル: 全データの約10分の1、ただし最低1
  const totalPoints = chartData.length
  const xInterval = Math.max(1, Math.floor(totalPoints / 10))

  const latestThreeMonth = data?.history[data.history.length - 1]?.threeMonthJPY
  const today = new Date().toISOString().slice(0, 10)
  // 予測開始日（chartData中で最初にforecastJPYが入る日付）
  const forecastStartDate = data?.forecast.find((p) => p.date >= today)?.date ?? today
  const breakEvenForecast = (!isNaN(buyNum) && buyNum > 0 && data)
    ? data.forecast.find((p) => p.date >= today && p.forecastJPY >= buyNum)
    : null

  return (
    <Modal isOpen={!!metal} onClose={onClose} size="3xl">
      <ModalOverlay bg="blackAlpha.300" />
      <ModalContent bg="white" boxShadow="lg">
        <ModalHeader
          fontSize="md"
          fontWeight="semibold"
          color="gray.800"
          borderBottom="1px solid"
          borderColor="gray.200"
          pb={3}
        >
          <HStack spacing={2}>
            <Text>{metal?.name}（{metal?.nameEn}）価格推移</Text>
            {data?.isLME && (
              <Badge colorScheme="blue" fontSize="xs" variant="subtle">LME現物 + 3ヶ月先物</Badge>
            )}
          </HStack>
        </ModalHeader>
        <ModalCloseButton color="gray.500" />
        <ModalBody pb={6} bg="white">
          {isLoading ? (
            <Flex justify="center" h="200px" align="center">
              <Spinner color="gray.400" />
            </Flex>
          ) : (
            <>
              <HStack mb={4} spacing={3} flexWrap="wrap">
                <Text fontSize="sm" color="gray.600" whiteSpace="nowrap">
                  買取価格（¥/{displayUnit}）:
                </Text>
                <Input
                  size="sm"
                  type="number"
                  placeholder="例: 1200"
                  value={buyPrice}
                  onChange={(e) => setBuyPrice(e.target.value)}
                  w="140px"
                  bg="white"
                  borderColor="gray.300"
                  _hover={{ borderColor: 'gray.400' }}
                  _focus={{ borderColor: 'blue.400', boxShadow: 'none' }}
                />
                {breakEvenForecast && (
                  <Text fontSize="sm" color="purple.600" fontWeight="bold">
                    → {breakEvenForecast.date} 頃に回収見込み
                  </Text>
                )}
                {!breakEvenForecast && !isNaN(buyNum) && buyNum > 0 && data?.isLME && latestThreeMonth != null && (
                  <Text fontSize="sm" color={latestThreeMonth >= buyNum ? 'green.600' : 'orange.500'} fontWeight="bold">
                    3ヶ月先物 ¥{latestThreeMonth.toLocaleString()} {latestThreeMonth >= buyNum ? '→ 買取価格以上' : '→ 買取価格未満'}
                  </Text>
                )}
              </HStack>

              <Box h="300px">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData} margin={{ top: 4, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 10, fill: '#718096' }}
                      interval={xInterval}
                      tickFormatter={formatDate}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#718096' }}
                      tickFormatter={(v) => `¥${Number(v).toLocaleString()}`}
                      width={82}
                    />
                    <Tooltip
                      contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12 }}
                      formatter={(v) => [`¥${Number(v).toLocaleString()}/${displayUnit}`, '']}
                    />
                    <Legend
                      iconSize={12}
                      wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
                      formatter={(value) => (
                        <span style={{ color: '#2d3748', fontWeight: 500 }}>{value}</span>
                      )}
                    />
                    <Line
                      dataKey="現物"
                      stroke="#2563eb"
                      dot={false}
                      strokeWidth={1.5}
                      connectNulls={false}
                    />
                    {data?.isLME && (
                      <Line
                        dataKey="3ヶ月先物"
                        stroke="#dc2626"
                        dot={false}
                        strokeWidth={1.5}
                        strokeDasharray="6 3"
                        connectNulls={false}
                      />
                    )}
                    <Line
                      dataKey="予測"
                      stroke="#16a34a"
                      dot={false}
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                      connectNulls={false}
                    />
                    {/* 予測エリアの背景 */}
                    {data?.forecast && data.forecast.length > 0 && (
                      <ReferenceArea
                        x1={forecastStartDate}
                        fill="#f0fdf4"
                        fillOpacity={0.6}
                      />
                    )}
                    {/* 今日の縦線 */}
                    <ReferenceLine
                      x={forecastStartDate}
                      stroke="#9ca3af"
                      strokeWidth={1.5}
                      label={{ value: '今日', position: 'insideTopLeft', fontSize: 10, fill: '#6b7280' }}
                    />
                    {!isNaN(buyNum) && buyNum > 0 && (
                      <ReferenceLine
                        y={buyNum}
                        stroke="#38a169"
                        strokeDasharray="4 3"
                        strokeWidth={1.5}
                        label={{
                          value: `買取 ¥${buyNum.toLocaleString()}`,
                          position: 'insideTopRight',
                          fontSize: 11,
                          fill: '#38a169',
                        }}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </Box>

              <Text fontSize="xs" color="gray.400" mt={3}>
                {data?.isLME
                  ? (data.key === 'copper' || data.key === 'aluminum'
                    ? '※ 現物・3ヶ月先物はLME公式終値（Westmetall）／ 緑線はCME実際の限月先物価格（Yahoo Finance・月次）'
                    : '※ 現物・3ヶ月先物はLME公式終値（Westmetall）／ 緑線はLME Cash〜3M価格を91日シフトした日次フォワードカーブ')
                  : '※ 金・銀は現物価格のみ（Stooq）'}
              </Text>
            </>
          )}
        </ModalBody>
      </ModalContent>
    </Modal>
  )
}
