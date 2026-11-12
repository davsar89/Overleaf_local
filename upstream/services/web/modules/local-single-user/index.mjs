import mongodb from 'mongodb-legacy'
import UserCreator from '../../app/src/Features/User/UserCreator.mjs'
import UserGetter from '../../app/src/Features/User/UserGetter.mjs'
import UserSessionsManager from '../../app/src/Features/User/UserSessionsManager.mjs'
import SessionManager from '../../app/src/Features/Authentication/SessionManager.mjs'
import FolderLinkManager from '../../app/src/Features/FolderLink/FolderLinkManager.mjs'

// One identity per installation; a fixed primary key also prevents startup races.
const userId = new mongodb.ObjectId('6ac91f700000000000000001')
const email = 'local@overleaf.invalid'
let pendingUser

async function getLocalUser() {
  const existing = await UserGetter.promises.getUser(userId)
  if (existing) {
    if (existing.email !== email || existing.suspended) {
      throw new Error('Local Overleaf identity is unavailable')
    }
    return existing
  }
  try {
    return await UserCreator.promises.createNewUser({
      _id: userId,
      email,
      first_name: 'Local',
      last_name: 'Workspace',
      analyticsId: userId.toString(),
      holdingAccount: false,
      isAdmin: true,
    }, { confirmedAt: new Date() })
  } catch (error) {
    if (error.code !== 11000) throw error
    const user = await UserGetter.promises.getUser(userId)
    if (!user || user.email !== email || user.suspended) throw error
    return user
  }
}

async function enterWorkspace(req, res, next) {
  // Docker forwards loopback clients through its bridge, so validate Host rather
  // than the container's remote IP. The published port must remain loopback-only.
  if (!['localhost', '127.0.0.1'].includes(req.hostname)) {
    return res.sendStatus(403)
  }
  if (String(SessionManager.getLoggedInUserId(req.session)) !== String(userId)) {
    // Coalesce simultaneous first visits, but retry after a database failure.
    pendingUser ||= getLocalUser().finally(() => { pendingUser = undefined })
    const user = await pendingUser
    user._login_req_ip = req.ip
    await new Promise((resolve, reject) => {
      req.login(user, { keepSessionInfo: true }, error => error ? reject(error) : resolve())
    })
    delete req.session.csrfSecret
    req.session.analyticsId = user.analyticsId
    await new Promise((resolve, reject) => {
      req.session.save(error => error ? reject(error) : resolve())
    })
    await UserSessionsManager.promises.trackSession(user, req.sessionID)
  }
  next()
}

const entryPages = new Set(['/', '/launchpad', '/login', '/register', '/logout'])

export default {
  // projects are folders on disk, kept in step with the editor (FolderLink)
  start: () => FolderLinkManager.start(),
  router: {
    applyNonCsrfRouter(webRouter) {
      // This extension runs after Passport and before Overleaf's CSRF middleware.
      // Private API routes never pass through this local browser session handler.
      webRouter.use((req, res, next) => {
        enterWorkspace(req, res, next).catch(next)
      })
      webRouter.use((req, res, next) => {
        if (!entryPages.has(req.path) && !req.path.startsWith('/launchpad/')) return next()
        if (req.method === 'GET' || req.method === 'HEAD') return res.redirect('/project')
        // Keep normal CSRF enforcement even on the intercepted auth forms.
        webRouter.csrf.middleware(req, res, error => {
          if (error) return next(error)
          res.redirect(303, '/project')
        })
      })
    },
  },
}
