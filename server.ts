import cluster, { Worker} from 'node:cluster'
import os from 'os'
import { createApp } from './src/app'

const PORT= process.env.PORT || 3000
const MAX_RESTARTS=10
const delay=1000
const STABLE_DELAY=60000

const crashCounts = new Map<number, number>();
const startTimes = new Map<number, number>();

if(cluster.isPrimary){
    const numCpus = os.availableParallelism()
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

    const app = createApp()
    
    app.listen(PORT, ()=>{
       console.log(`api is running on port ${PORT}`)
    })
}
