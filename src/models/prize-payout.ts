import { AtlanticBreakdown } from './atlantic-breakdown'
import { RegionBreakdown } from './region-breakdown'

export interface PrizePayout {
  atlantic_breakdowns: AtlanticBreakdown[] | null
  guaranteed_prize_english: string | null
  guaranteed_prize_french: string | null
  guaranteed_prize_type: string | null
  number_of_prizes: number
  prize_value: number
  region_breakdowns: RegionBreakdown[] | null
  type: string
}
