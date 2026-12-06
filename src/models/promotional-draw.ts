import { PrizePayout } from './prize-payout'

export interface PromotionalDraw {
  winning_numbers: string[]
  prize_payouts: PrizePayout[]
  bonus_number: string | null
}
