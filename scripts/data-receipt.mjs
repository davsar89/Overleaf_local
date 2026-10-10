import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const source=process.env.OVERLEAF_SOURCE||path.join(root,'upstream')
createRequire(import.meta.url)(path.join(source,'.pnp.cjs')).setup()
const {MongoClient,BSON}=createRequire(path.join(source,'services/web/package.json'))('mongodb')
const client=new MongoClient(process.argv[2],{directConnection:true})
const result={}
try{
 const db=client.db('sharelatex')
 for(const {name} of await db.listCollections().toArray()){
  const digest=crypto.createHash('sha256');let count=0
  for await(const document of db.collection(name).find().sort({_id:1})) { digest.update(BSON.EJSON.stringify(document,{relaxed:false})); count++ }
  result[name]={count,sha256:digest.digest('hex')}
 }
 fs.writeFileSync(process.argv[3],JSON.stringify(result,null,2))
 console.log(`Recorded ${Object.keys(result).length} collections without printing their contents.`)
}finally{await client.close()}
