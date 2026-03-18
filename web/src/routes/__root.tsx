import { createRootRoute, Link, Outlet } from '@tanstack/react-router'
import {
  Box,
  Container,
  Heading,
  Text,
  Flex,
  Badge,
} from '@chakra-ui/react'

export const Route = createRootRoute({
  component: RootLayout,
})

function RootLayout() {
  return (
    <Box minH="100vh" bg="white">
      <Box borderBottom="1px solid" borderColor="gray.200" bg="white">
        <Container maxW="1200px" py={4}>
          <Flex justify="space-between" align="center">
            <Link to="/" style={{ textDecoration: 'none' }}>
              <Heading size="lg" color="gray.800" fontWeight="bold">
                gajagaja
              </Heading>
              <Text color="gray.500" fontSize="xs" mt={0.5}>
                金属スクラップ買取レート算出
              </Text>
            </Link>
            <Badge
              colorScheme="green"
              variant="subtle"
              px={3}
              py={1}
              borderRadius="full"
              fontSize="xs"
            >
              1分ごと自動更新
            </Badge>
          </Flex>
        </Container>
      </Box>
      <Container maxW="1200px" py={6}>
        <Outlet />
      </Container>
    </Box>
  )
}
