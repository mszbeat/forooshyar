import { OrderStatus } from '@prisma/client';

/** Fulfillment changes never undo a successful payment. */
export const PAID_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PAID,
  OrderStatus.PREPARING,
  OrderStatus.SHIPPED,
  OrderStatus.COMPLETED,
];
