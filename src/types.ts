export type Role = 'admin' | 'customer'

export interface Profile {
  id: string
  full_name: string
  role: Role
}

export interface Product {
  id: string
  slug: string
  name: string
  category: string
  description: string
  price: number
  stock: number
  image_url: string
  is_featured: boolean
  is_available: boolean
  created_at?: string
}

export interface CartLine {
  product: Product
  quantity: number
}

export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'ready' | 'completed' | 'cancelled'

export interface OrderItem {
  id: string
  product_id: string
  product_name: string
  unit_price: number
  quantity: number
  line_total: number
}

export interface Order {
  id: string
  user_id: string
  customer_name: string
  phone: string
  delivery_address: string
  notes: string
  payment_method: 'transfer' | 'cod'
  status: OrderStatus
  subtotal: number
  delivery_fee: number
  total: number
  integrity_hash: string | null
  created_at: string
  order_items?: OrderItem[]
}
