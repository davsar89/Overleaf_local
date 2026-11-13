const config = require('./webpack.config.prod.js')
const normalize = file => file.replaceAll('\\', '/')
for (const rule of config.module.rules) {
  // PnP worker subprocesses do not inherit the Windows hooks. Compile Sass here.
  if (Array.isArray(rule.use)) rule.use = rule.use.filter(item => item?.loader !== 'thread-loader')
  if (Array.isArray(rule.use)) for (const item of rule.use) if (item?.loader === 'sass-loader') item.options.api='modern'
  if (Array.isArray(rule.use)) {
    const resolve=rule.use.findIndex(item=>item?.loader==='resolve-url-loader')
    const postcss=rule.use.findIndex(item=>item?.loader==='postcss-loader')
    if(resolve>=0&&postcss>resolve) [rule.use[resolve],rule.use[postcss]]=[rule.use[postcss],rule.use[resolve]]
  }
  // Upstream conditions assume POSIX paths, including the dependency exclusion.
  if (rule.test instanceof RegExp) { const test=rule.test; rule.test=file=>test.test(normalize(file)) }
  if (Array.isArray(rule.exclude)) rule.exclude=rule.exclude.map(item=>item instanceof RegExp ? file=>item.test(normalize(file)) : item)
}
// Installers get the production build (React's production code, minified; no source maps, which
// aren't shipped). The watcher (--watch) keeps the development build. The minifiers' workers are
// PnP subprocesses too: on Windows they run in the build process.
for (const minimizer of config.optimization.minimizer) minimizer.options.parallel = process.platform !== 'win32'
module.exports = process.argv.includes('--watch')
  ? {...config, mode:'development', devtool:'source-map', optimization:{...config.optimization,minimize:false}}
  : {...config, devtool:false}
