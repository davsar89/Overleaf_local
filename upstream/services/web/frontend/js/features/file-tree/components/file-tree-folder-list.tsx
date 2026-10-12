import classNames from 'classnames'

import FileTreeDoc from './file-tree-doc'
import FileTreeFolder from './file-tree-folder'
import { sortedEntries } from '../util/sorted-entries'
import { useFileTreeSort } from '../contexts/file-tree-sort'
import { Folder } from '../../../../../types/folder'
import { Doc } from '../../../../../types/doc'
import { FileRef } from '../../../../../types/file-ref'
import { ConnectDropTarget } from 'react-dnd'

function FileTreeFolderList({
  folders,
  docs,
  files,
  classes = {},
  dropRef = null,
  children,
  dataTestId,
}: {
  folders: Folder[]
  docs: Doc[]
  files: FileRef[]
  classes?: { root?: string }
  dropRef?: ConnectDropTarget | null
  children?: React.ReactNode
  dataTestId?: string
}) {
  const sort = useFileTreeSort()

  return (
    <ul
      className={classNames(
        'list-unstyled',
        'file-tree-folder-list',
        classes.root
      )}
      role="tree"
      ref={dropRef}
      data-testid={dataTestId}
    >
      <div className="file-tree-folder-list-inner">
        {sortedEntries({ folders, docs, fileRefs: files }, sort).map(
          ({ kind, entity }) =>
            kind === 'folder' ? (
              <FileTreeFolder
                key={entity._id}
                name={entity.name}
                id={entity._id}
                folders={entity.folders}
                docs={entity.docs}
                files={entity.fileRefs}
              />
            ) : (
              <FileTreeDoc
                key={entity._id}
                name={entity.name}
                id={entity._id}
                isFile={kind === 'file'}
                isLinkedFile={
                  kind === 'file' &&
                  entity.linkedFileData &&
                  !!entity.linkedFileData.provider
                }
              />
            )
        )}
        {children}
      </div>
    </ul>
  )
}

export default FileTreeFolderList
