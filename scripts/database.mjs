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
      await admin.command({ replSetInitiate: { _id: 'overleaf', members: [{ _id: 0, host: `${process.env.OVERLEAF_INTERNAL_HOST}:27017` }] } })
    }
    for (let i=0; i<60; i++) {
      if ((await admin.command({ hello: 1 })).isWritablePrimary) process.exit(0)
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('MongoDB replica set did not elect a primary')
  } else if (process.argv[2] === 'stop') {
    try { await admin.command({ shutdown: 1 }) } catch(error) { if (!/closed|network|ECONNRESET/i.test(error.message)) throw error }
  } else {
    console.log(JSON.stringify({users:await client.db('sharelatex').collection('users').countDocuments(),projects:await client.db('sharelatex').collection('projects').countDocuments()}))
  }
} finally { await client.close() }
