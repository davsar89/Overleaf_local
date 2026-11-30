import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {convertDocument,setLineNumbers} from '../upstream/services/web/app/src/Features/JournalTemplates/JournalTemplateConverter.mjs'
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const win=process.platform==='win32',texRoot=process.env.OVERLEAF_TEX_ROOT||path.join(root,'runtime/tex')
// MiKTeX on Windows, TeX Live on Linux (scripts/prepare-runtime.sh).
const bin=path.join(texRoot,win?'texmfs/install/miktex/bin/x64':'bin/x86_64-linux')
const work=path.join(root,'.dev-profile','tex checks é')
fs.mkdirSync(work,{recursive:true});fs.cpSync(path.join(root,'test/fixtures'),work,{recursive:true})
fs.cpSync(path.join(root,'upstream/services/web/app/templates/project_files/example-project-sp'),path.join(work,'images'),{recursive:true})
// The template switcher's output for the biblatex fixture: AGU (GRL), then back to article.
const switched=path.join(work,'agu-switch')
fs.cpSync(path.join(root,'upstream/services/web/app/templates/journal-templates/agu'),switched,{recursive:true})
fs.copyFileSync(path.join(root,'test/fixtures/references.bib'),path.join(switched,'references.bib'))
// With hyperref and a table: agujournal2019 compiles them only with the fixes the switch adds.
const source=fs.readFileSync(path.join(root,'test/fixtures/bibliography.tex'),'utf8').replace('\\begin{document}','\\usepackage{hyperref}\n\\begin{document}').replace('\\printbibliography','\\begin{tabular}{lc}a&1\\\\\\hline\\end{tabular}\n\\printbibliography')
const agu=convertDocument(source,{template:'agu',journal:'Geophysical Research Letters'}).text
fs.writeFileSync(path.join(switched,'main.tex'),agu)
fs.writeFileSync(path.join(switched,'article.tex'),convertDocument(agu,{template:'article'}).text)
// An AGU document with the habits the switch corrects: the older agujournal class, "GRL", \author and
// \maketitle (agujournal2019 has neither), apacite loaded again with options (an option clash) and \citep.
const variant=String.raw`\documentclass[draft,linenumbers]{agujournal}
\usepackage[natbibapa]{apacite}
\journalname{GRL}
\begin{document}
\title{Variant}
\author{Ada Lovelace\\University of Bergen\\ada@uib.no}
\maketitle
\section{Introduction}
Cold water rises \citep{einstein1905}.
\bibliography{references}
\end{document}
`
fs.writeFileSync(path.join(switched,'variant.tex'),convertDocument(variant,{template:'agu',journal:'Geophysical Research Letters'}).text)
// Line numbers on and off in each template (setLineNumbers), from an authblk preprint. The log reports lineno's line counter at the end:
// above 1 only when lines were numbered. By hand (pdftotext), the paragraph before the align is numbered too.
const lineno=path.join(work,'lineno');fs.mkdirSync(lineno,{recursive:true})
for(const d of ['agu','copernicus'])fs.cpSync(path.join(root,'upstream/services/web/app/templates/journal-templates',d),lineno,{recursive:true})
const prose='Cold water rises along the coast when the winds blow offshore. '.repeat(8)
const plain=`\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{authblk}\n\\title{Upwelling}\n\\author[1]{Ada Lovelace\\thanks{Corresponding author: \\texttt{ada@uib.no}}}\n\\affil[1]{University of Bergen}\n\\begin{document}\n\\maketitle\n\\section{Introduction}\n${prose}\n\\begin{align}a&=b\\end{align}\n${prose}\n\\end{document}\n`
const counter='\\AddToHook{enddocument/afterlastpage}{\\typeout{LINENUMBER=\\ifcsname c@linenumber\\endcsname\\arabic{linenumber}\\else 0\\fi}}\n\\begin{document}'
for(const [name,text] of Object.entries({article:plain,agu:convertDocument(plain,{template:'agu',journal:'Geophysical Research Letters'}).text,gmd:convertDocument(plain,{template:'gmd'}).text}))
 for(const on of [true,false])fs.writeFileSync(path.join(lineno,`${name}-${on?'on':'off'}.tex`),setLineNumbers(text,on).text.replace('\\begin{document}',counter))
const env={...process.env,LANG:'C',LC_ALL:'C',LC_CTYPE:'C',MIKTEX_REPOSITORY:process.argv.includes('--prime')?'':'http://127.0.0.1:9',PATH:(win?[bin,path.join(root,'runtime/perl/perl/bin'),path.join(root,'runtime/perl/c/bin'),process.env.SystemRoot+'/System32']:[bin,'/usr/bin','/bin']).join(path.delimiter)}
// As the app does (start.mjs): caches outside the read-only tree, and XeTeX finds TeX Live's fonts by name.
if(!win){
 Object.assign(env,{TEXMFVAR:path.join(work,'texmf-var'),TEXMFCONFIG:path.join(work,'texmf-config'),FONTCONFIG_FILE:path.join(work,'fonts.conf')})
 fs.writeFileSync(env.FONTCONFIG_FILE,`<?xml version="1.0"?>\n<fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include>${['opentype','truetype'].map(dir=>`<dir>${path.join(texRoot,'texmf-dist/fonts',dir).replaceAll('&','&amp;').replaceAll('<','&lt;')}</dir>`).join('')}</fontconfig>\n`)
}
const results=[]
for(const [name,engine,mode] of [['article','pdflatex','-pdf'],['slides','pdflatex','-pdf'],['bibliography','pdflatex','-pdf'],['agu-switch/main','pdflatex','-pdf'],['agu-switch/article','pdflatex','-pdf'],['agu-switch/variant','pdflatex','-pdf'],...['article','agu','gmd'].flatMap(n=>['on','off'].map(s=>[`lineno/${n}-${s}`,'pdflatex','-pdf'])),['unicode','xelatex','-xelatex'],['unicode','lualatex','-lualatex'],['images/main','pdflatex','-pdf'],['images/main','xelatex','-xelatex'],['images/main','lualatex','-lualatex']].filter(x=>(!process.argv.includes('--unicode-only')||x[0]==='unicode')&&(!process.argv.includes('--images-only')||x[0]==='images/main'))){
 const out=fs.openSync(path.join(work,`${name}-${engine}.transcript`),'w')
 const installer=process.argv.includes('--prime')?'--enable-installer':'--disable-installer'
 if(name==='images/main')fs.rmSync(path.join(work,'images/sample-eps-eps-converted-to.pdf'),{force:true})
 const result=spawnSync(path.join(bin,win?'latexmk.exe':'latexmk'),[mode,'-gg','-interaction=nonstopmode','-halt-on-error',`-${engine}=${engine}${win?' '+installer:''} %O %S`,path.basename(name)+'.tex'],{cwd:path.join(work,path.dirname(name)),env,windowsHide:true,timeout:300000,stdio:['ignore',out,out]});fs.closeSync(out)
 const pdf=path.join(work,name+'.pdf'),log=fs.readFileSync(path.join(work,name+'.log'),'utf8')
 const ok=result.status===0&&fs.existsSync(pdf)&&fs.readFileSync(pdf).subarray(0,5).toString()==='%PDF-'&&!/undefined references|undefined citations|^! /m.test(log)&&(!name.startsWith('lineno/')||Number(/^LINENUMBER=(\d+)/m.exec(log)?.[1])>1===name.endsWith('-on'))
 results.push({name,engine,ok,exitCode:result.status,error:result.error?.message})
 console.log(JSON.stringify(results.at(-1)))
}
fs.writeFileSync(path.join(work,'results.json'),JSON.stringify(results,null,2))
if(results.some(r=>!r.ok))process.exitCode=1
