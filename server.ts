import 'reflect-metadata'
import cluster, { Worker} from 'node:cluster'
import os from 'os'
import { App } from './src/app.js'
import { container, TOKENS } from './src/container.js'
import type { OrderSweeper } from './src/features/orders/order.sweeper.js'

const PORT= process.env.PORT || 3000
const MAX_RESTARTS=10
const delay=1000
const STABLE_DELAY=60000
const MAX_WORKERS=3

const crashCounts = new Map<number, number>();
const startTimes = new Map<number, number>();

if(cluster.isPrimary){
    const requested = Number.parseInt(process.env.WEB_CONCURRENCY ?? "", 10)
    const numCpus = Math.min(Number.isInteger(requested) && requested > 0 ? requested : os.availableParallelism(), MAX_WORKERS)
    console.log(`primary ${process.pid} forking ${numCpus} workers`)

    for(let i=0; i<numCpus; i++){
        cluster.fork()
    }

    cluster.on('exit', (worker: Worker, code , signal)=>{
         console.log(`Worker ${worker.process.pid} died (code: ${code}, signal: ${signal}). Rollback...`);

         const upTime = Date.now() - (startTimes.get(worker.id) ?? Date.now())
         const crashes = upTime > STABLE_DELAY ? 0: (crashCounts.get(worker.id) || 0)
         startTimes.delete(worker.id)
         crashCounts.delete(worker.id)

         if(crashes > MAX_RESTARTS){
            console.error(`Worker ${worker.process.pid} exceeded max restarts, giving up`);
            return;
         }


          setTimeout(() => {
            const newWorker = cluster.fork();
            startTimes.set(newWorker.id, Date.now());
            crashCounts.set(newWorker.id, crashes + 1);
            console.log(`Restarted as ${newWorker.process.pid} (attempt ${crashes + 1}/${MAX_RESTARTS})`);
        }, delay);
    })
}else{

    const app = new App().build()

    const server = app.listen(PORT, ()=>{
       console.log(`api is running on port ${PORT}`)
    })

    const sweeper = container.resolve<OrderSweeper>(TOKENS.OrderSweeper)
    sweeper.start()

    process.once('SIGTERM', ()=>{
       sweeper.stop()
       server.close(()=> process.exit(0))
    })
}
