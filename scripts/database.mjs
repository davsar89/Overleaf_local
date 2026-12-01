import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(path.join(process.env.OVERLEAF_SOURCE, 'services/web/package.json'))
const { MongoClient } = require('mongodb')
const client = new MongoClient(process.env.OVERLEAF_MONGO_URL, { directConnection: true })
try {
  await client.connect()
  const admin = client.db('admin')
  if (process.argv[2] === 'init') {
    try { await admin.command({ replSetGetStatus: 1 }) }
    catch (error) {
      if (error.code !== 94) throw error
      await admin.command({
        replSetInitiate: {
          _id: 'overleaf',
          writeConcernMajorityJournalDefault: false,
          members: [{ _id: 0, host: `${process.env.OVERLEAF_INTERNAL_HOST}:27017` }],
        },
      })
    }
    let writable = false
    for (let i=0; i<600; i++) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) { writable = true; break }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    if (!writable) throw new Error('MongoDB replica set did not elect a primary')
    // Avoid per-write journal fsyncs on a single-node local replica set; WiredTiger still batches
    // journal writes (500 ms) and checkpoints cleanly on shutdown.
    const cfg = (await admin.command({ replSetGetConfig: 1 })).config
    if (cfg.writeConcernMajorityJournalDefault !== false) {
      cfg.version += 1
      cfg.writeConcernMajorityJournalDefault = false
      await admin.command({ replSetReconfig: cfg })
    }
    const rwc = await admin.command({ getDefaultRWConcern: 1 })
    if (rwc.defaultWriteConcern?.w !== 1 || rwc.defaultWriteConcern?.j !== false) {
      await admin.command({ setDefaultRWConcern: 1, defaultWriteConcern: { w: 1, j: false } })
    }
    process.exit(0)
  } else if (process.argv[2] === 'stop') {
    try { await admin.command({ shutdown: 1 }) } catch(error) { if (!/closed|network|ECONNRESET/i.test(error.message)) throw error }
  } else {
    console.log(JSON.stringify({users:await client.db('sharelatex').collection('users').countDocuments(),projects:await client.db('sharelatex').collection('projects').countDocuments()}))
  }
} finally { await client.close() }
