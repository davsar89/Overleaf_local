import path from 'node:path'
export function resolveResourcePath(base, resource, paths = path) {
  const target = paths.resolve(base, resource)
  const relative = paths.relative(paths.resolve(base), target)
  if (paths.isAbsolute(resource) || !relative || relative === '..' || relative.startsWith('..' + paths.sep) || paths.isAbsolute(relative)) {
    throw new Error('resource path is outside root directory')
  }
  if (paths === path.win32 && resource.includes(':')) throw new Error('Alternate data streams are not supported')
  return paths.normalize(paths.join(base, resource))
}
