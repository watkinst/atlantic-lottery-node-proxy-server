import { createApp } from './app'
import { startCacheSweep } from './cache'
import { PORT } from './config'

startCacheSweep()

createApp().listen(PORT, () => console.log(`http://localhost:${PORT}`))
