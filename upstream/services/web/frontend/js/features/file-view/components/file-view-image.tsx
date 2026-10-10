import { useProjectContext } from '../../../shared/context/project-context'
import { BinaryFile } from '@/features/file-view/types/binary-file'

export default function FileViewImage({
  file,
  width,
  onLoad,
  onError,
}: {
  file: BinaryFile
  width?: number
  onLoad: (size: { width: number; height: number }) => void
  onError: () => void
}) {
  const { projectId } = useProjectContext()
  return (
    <img
      src={`/project/${projectId}/blob/${file.hash}`}
      onLoad={event =>
        onLoad({
          width: event.currentTarget.naturalWidth,
          height: event.currentTarget.naturalHeight,
        })
      }
      onError={onError}
      alt={file.name}
      style={width ? { width: `${width}px` } : undefined}
    />
  )
}
