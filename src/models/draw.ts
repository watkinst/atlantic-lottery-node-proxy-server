import { PrizePayout } from './prize-payout'

export interface Draw {
  providerdrawId: string
  bonus_number: string | null
  prize_payouts: PrizePayout[]
  tag: string | null
  tag_prize_payouts: PrizePayout[] | null
  winning_numbers: string[]
}
