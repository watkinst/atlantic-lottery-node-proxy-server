import { Draw } from './draw'
import { NextDraw } from './next-draw'
import { PromotionalDraw } from './promotional-draw'
import { GuaranteedDraw } from './guaranteed-draw'

export interface DrawData {
  draw: Draw
  draw_date: string
  game: string
  guaranteed_draws: GuaranteedDraw[] | null
  last_edit_date: string
  next_draw: NextDraw | null
  promotional_draws: PromotionalDraw[] | null
  standard_balls: number
  jackpot_balls: number
  jackpot_ball_drawn: boolean
}
