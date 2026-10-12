import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {checkUrl,publicKeys,redact,reason,sshHost,sshKeys} from '../upstream/services/web/app/src/Features/GitSync/GitRunner.mjs'

test('URLs: HTTPS, SSH, git, file; never options, ext:: or a password/token inside', () => {
  for(const url of ['https://github.com/a/b.git','git@git.app.uib.no:group/paper.git','ssh://git@host:2222/x.git','file:///C:/repos/x.git','https://user@gitlab.com/a/b'])checkUrl(url)
  for(const [url,code] of [['-uhack','bad_url'],['ext::sh -c touch% /tmp/x','bad_url'],['/srv/repo.git','bad_url'],['https://a b','bad_url'],
    ['https://oauth2:glpat-abcdefghij@gitlab.com/a/b','token_in_url'],['https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/a/b','token_in_url'],
    ['https://***@github.com/a/b','token_in_url']]) // as the settings show a remote with a token
    assert.throws(()=>checkUrl(url),{code},url)
  assert.equal(redact("fatal: unable to access 'https://me:secret@host/x/'"),"fatal: unable to access 'https://***@host/x/'")
  assert.equal(redact('ssh://git@host/x'),'ssh://git@host/x')
  assert.equal(sshHost('git@github.com:a/b.git'),'github.com');assert.equal(sshHost('ssh://git@host:2222/x'),'host:2222');assert.equal(sshHost('https://host/x'),undefined)
})

test('git messages become reasons a person can act on', () => {
  for(const [message,code] of [
    ['git@github.com: Permission denied (publickey).\r\nfatal: Could not read from remote repository.','auth_failed'],
    ["remote: You are not allowed to push code to this project.\nfatal: unable to access 'https://x/': The requested URL returned error: 403",'no_write_access'],
    ['ERROR: Permission to a/b.git denied to someone.','no_write_access'],
    ['remote: GitLab: You are not allowed to push code to protected branches on this project.','protected_branch'],
    [' ! [remote rejected] HEAD -> main (pre-receive hook declined)','rejected_by_remote'],
    [' ! [rejected]        HEAD -> main (fetch first)','non_fast_forward'],
    ['ERROR: Repository not found.\nfatal: Could not read from remote repository.','not_found'],
    ["fatal: unable to access 'https://x/': Could not resolve host: x",'network'],
    ['CONFLICT (content): Merge conflict in main.tex\nAutomatic merge failed; fix conflicts and then commit the result.','conflict'],
    ['fatal: refusing to merge unrelated histories','unrelated_histories'],
    ["error: invalid path 'a:b.tex'",'windows_names'],
    ['something else','failed'],
  ])assert.equal(reason(message),code,message)
})

test('SSH keys: private keys by their first line, passphrase-protected ones flagged, other files ignored', () => {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'git-runner-')),dir=path.join(home,'.ssh');fs.mkdirSync(dir)
  // an OpenSSH key starts "openssh-key-v1\0", then the cipher's length and name
  const openssh=cipher=>{const name=Buffer.from(cipher),len=Buffer.alloc(4);len.writeUInt32BE(name.length)
    return `-----BEGIN OPENSSH PRIVATE KEY-----\n${Buffer.concat([Buffer.from('openssh-key-v1\0'),len,name,Buffer.alloc(40)]).toString('base64')}\n-----END OPENSSH PRIVATE KEY-----\n`}
  const files={id_ed25519:openssh('none'),'work key':openssh('aes256-ctr'),id_ed25519_pub_only:'ssh-ed25519 AAAA x','id_ed25519.pub':'ssh-ed25519 AAAA x',
    legacy:'-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,00\n\nAAAA\n',pkcs8:'-----BEGIN ENCRYPTED PRIVATE KEY-----\nAAAA\n',
    github_token:'ghp_notarealtoken0000000000000000000000\n',known_hosts:'host ssh-ed25519 AAAA\n',config:'Host x\n',
    'work key.pub':'ecdsa-sha2-nistp256 AAAAE2Vj= me@laptop\n','legacy.pub':'not a key\n'}
  for(const [name,content] of Object.entries(files))fs.writeFileSync(path.join(dir,name),content)
  fs.mkdirSync(path.join(dir,'sockets'))
  return sshKeys(home).then(async keys=>{
    assert.deepEqual(keys.map(k=>[path.basename(k.path),k.encrypted]),[['id_ed25519',false],['legacy',true],['pkcs8',true],['work key',true]])
    // the public halves for the sign-in help: only real public key lines; pkcs8 has no .pub
    assert.deepEqual(await publicKeys(home),[{name:'id_ed25519.pub',key:'ssh-ed25519 AAAA x',encrypted:false},{name:'work key.pub',key:'ecdsa-sha2-nistp256 AAAAE2Vj= me@laptop',encrypted:true}])
    fs.rmSync(home,{recursive:true,force:true})
  })
})
