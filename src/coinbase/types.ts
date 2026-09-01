export interface ProductTicker {
  productId: string
  price: number
  bid: number
  ask: number
  volume24h: number
  pricePercentageChange24h: number
}

export interface CoinbaseCandle {
  start: string
  low: string
  high: string
  open: string
  close: string
  volume: string
}

export interface PlaceOrderRequest {
  client_order_id: string
  product_id: string
  side: 'BUY' | 'SELL'
  order_configuration: OrderConfiguration
}

export type OrderConfiguration =
  | { market_market_ioc: { quote_size?: string; base_size?: string } }
  | { limit_limit_gtc: { base_size: string; limit_price: string; post_only: boolean } }

export interface PlaceOrderResponse {
  success: boolean
  order_id?: string
  success_response?: { order_id: string; product_id: string; side: string }
  error_response?: { error: string; message: string; error_details?: string }
}

export interface Account {
  uuid: string
  currency: string
  available_balance: { value: string; currency: string }
}
