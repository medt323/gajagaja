import {
  Box, Text, HStack, VStack, Badge, Spinner, Flex, Grid,
} from '@chakra-ui/react'
import {
  ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine,
} from 'recharts'
import { useTatene, type MetalTatene } from '../hooks/usePrices'

interface MetalPanelProps {
  label: string
  data: MetalTatene
  signalThreshold: number
}

function MetalPanel({ label, data, signalThreshold: _ }: MetalPanelProps) {
  const change = data.changeFromYesterday
  const isUp = change != null && change > 0
  const isDown = change != null && change < 0

  const chartData = [
    ...data.historicalTatene.map((p) => ({
      date: p.date.slice(5),
      実績: p.tatene,
      予想: undefined as number | undefined,
    })),
    ...data.futureTatene.map((p) => ({
      date: p.date.slice(5),
      実績: undefined as number | undefined,
      予想: p.tatene,
    })),
  ]

  const allValues = [
    ...data.historicalTatene.map((p) => p.tatene),
    ...data.futureTatene.map((p) => p.tatene),
  ]
  const minVal = Math.min(...allValues)
  const maxVal = Math.max(...allValues)
  const yDomain = [Math.floor(minVal * 0.995), Math.ceil(maxVal * 1.005)]

  return (
    <Box border="1px solid" borderColor="gray.200" borderRadius="md" p={3} bg="white">
      {/* ヘッダー */}
      <HStack justify="space-between" mb={2} flexWrap="wrap" gap={1}>
        <HStack spacing={2}>
          <Text fontSize="sm" fontWeight="semibold" color="gray.700">{label}</Text>
          {data.signal && (
            <Badge colorScheme={data.signal === 'up' ? 'red' : 'blue'} fontSize="xs" px={2}>
              改定シグナル
            </Badge>
          )}
        </HStack>
        <VStack spacing={0} align="flex-end">
          <Text fontSize="xs" color="gray.400">理論建値</Text>
          <Text fontSize="md" fontWeight="bold" color="gray.800">
            {data.todayTatene != null ? `¥${data.todayTatene.toLocaleString()}/kg` : '—'}
          </Text>
        </VStack>
      </HStack>

      {/* 前日比 */}
      {change != null && (
        <Text
          fontSize="xs"
          fontWeight="medium"
          color={isUp ? 'red.500' : isDown ? 'blue.500' : 'gray.400'}
          mb={2}
        >
          前日比: {isUp ? '▲' : isDown ? '▼' : '±'}
          {change !== 0 ? `${Math.abs(change).toLocaleString()}円` : '変動なし'}
        </Text>
      )}

      {/* チャート */}
      <Box h="120px">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 2, right: 8, left: 0, bottom: 2 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="date" tick={{ fontSize: 8, fill: '#718096' }} interval={4} />
            <YAxis
              domain={yDomain}
              tick={{ fontSize: 9, fill: '#718096' }}
              tickFormatter={(v) => `¥${Number(v).toLocaleString()}`}
              width={68}
            />
            <Tooltip
              contentStyle={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 10 }}
              formatter={(v) => [`¥${Number(v).toLocaleString()}/kg`, '']}
            />
            <Line dataKey="実績" stroke="#2563eb" dot={false} strokeWidth={1.5} connectNulls={false} />
            <Line
              dataKey="予想" stroke="#16a34a" dot={{ r: 2.5, fill: '#16a34a', strokeWidth: 0 }}
              strokeWidth={1.5} strokeDasharray="4 3" connectNulls={false}
            />
            {data.todayTatene != null && (
              <ReferenceLine
                y={data.todayTatene} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1}
                label={{ value: `¥${data.todayTatene.toLocaleString()}`, position: 'insideTopRight', fontSize: 9, fill: '#b45309' }}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </Box>

      <Text fontSize="10px" color="gray.400" mt={1}>※ {data.note}</Text>
    </Box>
  )
}

export function TateneCard() {
  const { data, isLoading } = useTatene()

  if (isLoading) {
    return (
      <Flex justify="center" h="80px" align="center">
        <Spinner size="sm" color="gray.400" />
      </Flex>
    )
  }

  if (!data) return null

  return (
    <Box>
      <HStack mb={3} spacing={2}>
        <Text fontSize="sm" fontWeight="semibold" color="gray.700">国内建値予想</Text>
        <Badge colorScheme="orange" variant="subtle" fontSize="xs">理論値</Badge>
        <Text fontSize="xs" color="gray.400">USD/JPY: {data.usdjpy}</Text>
      </HStack>
      <Grid templateColumns={{ base: '1fr', md: 'repeat(3, 1fr)' }} gap={3}>
        <MetalPanel label="銅" data={data.copper} signalThreshold={data.signalThreshold} />
        <MetalPanel label="アルミ" data={data.aluminum} signalThreshold={data.signalThreshold} />
        <MetalPanel label="真鍮（MS58）" data={data.brass} signalThreshold={data.signalThreshold} />
      </Grid>
    </Box>
  )
}
