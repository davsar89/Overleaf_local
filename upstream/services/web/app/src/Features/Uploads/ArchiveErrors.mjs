import Errors from '../Errors/Errors.js'

export class InvalidZipFileError extends Errors.BackwardCompatibleError {
  constructor(options) {
    super({
      message: 'invalid_zip_file',
      ...options,
    })
  }
}

export class EmptyZipFileError extends InvalidZipFileError {
  constructor(options) {
    super({
      message: 'empty_zip_file',
      ...options,
    })
  }
}

export class ZipContentsTooLargeError extends InvalidZipFileError {
  constructor(options) {
    super({
      message: 'zip_contents_too_large',
      ...options,
    })
  }
}

// Desktop: an imported folder (or, later, a Git repository) with no .tex file to compile
export class NoTexFileError extends InvalidZipFileError {
  constructor(options) {
    super({
      message: 'folder_has_no_tex_file',
      ...options,
    })
  }
}

// Desktop: two files that end up with the same name, after SafePath.clean or on a
// case-insensitive disk
export class DuplicateFolderEntryError extends InvalidZipFileError {
  constructor(options) {
    super({
      message: 'folder_duplicate_name',
      ...options,
    })
  }
}

export default {
  InvalidZipFileError,
  EmptyZipFileError,
  ZipContentsTooLargeError,
  NoTexFileError,
  DuplicateFolderEntryError,
}
