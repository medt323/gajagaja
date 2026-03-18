import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import {
  Box, Flex, Spinner, Alert, AlertIcon, Text,
  Table, Thead, Tbody, Tr, Th, Td, Input, HStack, Button, Badge,
} from '@chakra-ui/react'
import { usePrices } from '../hooks/usePrices'
import { PriceChartModal } from '../components/PriceChartModal'
import { TateneCard } from '../components/TateneCard'
import type { MetalPrice } from '../types'

export const Route = createFileRoute('/')({
  component: DashboardPage,
})

function DashboardPage() {
  const { data, isLoading, error, dataUpdatedAt } = usePrices()
  const [margins, setMargins] = useState<Record<string, string>>({})
  const [selectedMetal, setSelectedMetal] = useState<{ metal: MetalPrice; buyPrice: number | null } | null>(null)

  if (isLoading) {
    return (
      <Flex justify="center" align="center" h="300px">
        <Spinner size="xl" color="gray.400" thickness="3px" />
      </Flex>
    )
  }

  if (error) {
    return (
      <Alert status="error" borderRadius="md">
        <AlertIcon />
        APIサーバーに接続できません。
      </Alert>
    )
  }

  if (!data) return null

  const handleMarginChange = (key: string, value: string) => {
    setMargins((prev) => ({ ...prev, [key]: value }))
  }

  return (
    <Box>
      <Flex justify="space-between" align="center" mb={4}>
        <HStack spacing={4}>
          <Text fontSize="sm" color="gray.500">
            USD/JPY:{' '}
            <Text as="span" fontWeight="bold" color="gray.700">{data.usdjpy}</Text>
          </Text>
          <Badge colorScheme="blue" variant="subtle" fontSize="xs">LME公式終値 (Westmetall)</Badge>
        </HStack>
        {dataUpdatedAt > 0 && (
          <Text color="gray.400" fontSize="xs">
            最終更新: {new Date(dataUpdatedAt).toLocaleTimeString('ja-JP')}
          </Text>
        )}
      </Flex>

      <Box border="1px solid" borderColor="gray.200" borderRadius="md" overflow="hidden">
        <Table size="sm">
          <Thead bg="gray.50">
            <Tr>
              <Th py={3} color="gray.600" fontSize="xs">金属</Th>
              <Th py={3} color="gray.600" fontSize="xs" isNumeric>現物 (Cash)</Th>
              <Th py={3} color="gray.600" fontSize="xs" isNumeric>3ヶ月先物</Th>
              <Th py={3} color="gray.600" fontSize="xs" isNumeric>コンタンゴ</Th>
              <Th py={3} color="gray.600" fontSize="xs" isNumeric w="110px">利益率 %</Th>
              <Th py={3} color="gray.600" fontSize="xs" isNumeric>買取価格</Th>
              <Th py={3} w="70px"></Th>
            </Tr>
          </Thead>
          <Tbody>
            {data.metals.map((metal) => {
              const marginStr = margins[metal.key] ?? ''
              const margin = marginStr !== '' && !isNaN(parseFloat(marginStr)) ? parseFloat(marginStr) : null
              const buyPrice = margin !== null
                ? Math.floor(metal.cashJPY * (1 - margin / 100))
                : null
              const isOverMarket = buyPrice !== null && buyPrice > metal.cashJPY
              const contangoPositive = metal.contango > 0

              return (
                <Tr key={metal.key} _hover={{ bg: 'gray.50' }}>
                  <Td py={3}>
                    <Text fontWeight="medium" fontSize="sm">{metal.name}</Text>
                    <Text fontSize="xs" color="gray.400">{metal.nameEn}</Text>
                  </Td>
                  <Td isNumeric py={3}>
                    <Text fontSize="sm" fontWeight="bold">
                      ¥{metal.cashJPY.toLocaleString()}/{metal.displayUnit}
                    </Text>
                    <Text fontSize="xs" color="gray.400">
                      ${metal.cashUSD.toLocaleString()}/t
                    </Text>
                  </Td>
                  <Td isNumeric py={3}>
                    {metal.isLME ? (
                      <>
                        <Text fontSize="sm" fontWeight="bold" color={contangoPositive ? 'orange.600' : 'blue.600'}>
                          ¥{metal.threeMonthJPY.toLocaleString()}/{metal.displayUnit}
                        </Text>
                        <Text fontSize="xs" color="gray.400">
                          ${metal.threeMonthUSD.toLocaleString()}/t
                        </Text>
                      </>
                    ) : (
                      <Text fontSize="xs" color="gray.300">—</Text>
                    )}
                  </Td>
                  <Td isNumeric py={3}>
                    {metal.isLME ? (
                      <Text fontSize="xs" fontWeight="medium" color={contangoPositive ? 'orange.500' : 'blue.500'}>
                        {contangoPositive ? '+' : ''}{metal.contango.toLocaleString()}
                        <Text as="span" color="gray.400" fontWeight="normal"> ¥/{metal.displayUnit}</Text>
                      </Text>
                    ) : (
                      <Text fontSize="xs" color="gray.300">—</Text>
                    )}
                  </Td>
                  <Td isNumeric py={3}>
                    <Input
                      size="sm"
                      type="number"
                      textAlign="right"
                      w="72px"
                      ml="auto"
                      placeholder="0"
                      value={marginStr}
                      onChange={(e) => handleMarginChange(metal.key, e.target.value)}
                      borderColor="gray.300"
                      _hover={{ borderColor: 'gray.400' }}
                    />
                  </Td>
                  <Td isNumeric py={3}>
                    {buyPrice !== null ? (
                      <Text fontSize="sm" fontWeight="bold" color={isOverMarket ? 'red.500' : 'green.600'}>
                        ¥{buyPrice.toLocaleString()}/{metal.displayUnit}
                      </Text>
                    ) : (
                      <Text fontSize="sm" color="gray.300">—</Text>
                    )}
                  </Td>
                  <Td py={3}>
                    <Button
                      size="xs"
                      variant="outline"
                      colorScheme="blue"
                      onClick={() => setSelectedMetal({ metal, buyPrice })}
                    >
                      予測
                    </Button>
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      </Box>

      <Text fontSize="xs" color="gray.400" mt={3}>
        ※ LME現物・3ヶ月先物はWestmetall公式データ。コンタンゴ（+）= 先物高、バックワーデーション（−）= 先物安
      </Text>

      <Box mt={4}>
        <TateneCard />
      </Box>

      <PriceChartModal
        metal={selectedMetal?.metal ?? null}
        initialBuyPrice={selectedMetal?.buyPrice ?? null}
        onClose={() => setSelectedMetal(null)}
      />
    </Box>
  )
}
