export interface NextDraw {
  providerDrawId: string
  draw_date: string
  jackpot: number
  jackpot2: number | null
  classic_jackpot: number | null
  estimated_jackpot: boolean | null
  estimated_number_of_promotional_draws: number | null
  estimated_number_of_promotional_draws2: number | null
  guaranteed_prize_english: string | null
  guaranteed_prize_french: string | null
  guaranteed_prize_type: string | null
  standard_balls: number | null
  jackpot_balls: number | null
}
