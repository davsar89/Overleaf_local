import { pathToFileURL, fileURLToPath } from 'node:url'
import {registerCommands} from '../upstream/libraries/desktop-runtime/lifecycle.mjs'
import {promisify} from 'node:util'
if(process.env.OVERLEAF_DESKTOP_SERVICE){
  registerCommands({
    commit:()=>process.exit(0),
    async flush(){
      const service=process.env.OVERLEAF_DESKTOP_SERVICE
      if(service==='document-updater'){
        const {default:flusher}=await import('../upstream/services/document-updater/app/js/ProjectFlusher.js')
        const {failure}=await flusher.promises.flushAllProjects({limit:100000,concurrency:5,logProgress:1000})
        if(failure.length)throw new Error(`${failure.length} projects could not be saved`)
      }else if(service==='project-history'){
        const redis=await import('../upstream/services/project-history/app/js/RedisManager.js')
        const updates=await import('../upstream/services/project-history/app/js/UpdatesProcessor.js')
        for(const id of await redis.promises.getProjectIdsWithHistoryOps(null))await promisify(updates.processUpdatesForProject)(id)
        if((await redis.promises.getProjectIdsWithHistoryOps(null)).length)throw new Error('History still has unsaved updates')
      }else throw new Error(`Cannot flush ${service}`)
    }
  })
}
// Windows cannot deliver POSIX termination signals to Node. IPC invokes the
// application's existing shutdown handlers before the supervisor stops databases.
process.on('message', message => {
  if (message !== 'shutdown') return
  if (process.listenerCount('SIGTERM')) process.emit('SIGTERM', 'SIGTERM')
  else process.exit(0)
  process.disconnect?.()
})
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const entry = process.argv.splice(2, 1)[0]
  process.argv[1] = entry
  await import(pathToFileURL(entry).href)
}
