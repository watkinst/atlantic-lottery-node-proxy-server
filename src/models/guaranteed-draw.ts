import { PrizePayout } from './prize-payout'

export interface GuaranteedDraw {
  winning_number: string
  prize_payouts: PrizePayout[]
}
